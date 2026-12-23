"""
Messages between families (portal accounts) and the school.

A conversation is about one student and has a topic; the topic decides
which office answers it (fees -> finance, results -> academic,
registration and general -> registrar). Admins see every topic.
Attachments live outside the public media URL and are sent only through
these views after the same checks as the conversation itself.
"""
import datetime
import logging

from django import forms
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Avg, F, Q
from django.http import FileResponse
from django.utils import timezone
from rest_framework import status, views
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from .arabic import student_search
from . import guardians, push, subscriptions
from .models import CannedReply, Conversation, ConversationMessage, PortalAccount, StaffProfile
from .permissions import ACADEMIC, ADMIN, FINANCE, REGISTRAR, STAGE_MANAGER, RolePermission
from .permissions import effective_role as get_role
from .portal import PortalView, _current_enrollment, _student_of, account_students

logger = logging.getLogger(__name__)

ROUTE = {
    Conversation.TOPIC_FEES: FINANCE,
    Conversation.TOPIC_RESULTS: ACADEMIC,
    Conversation.TOPIC_REGISTRATION: REGISTRAR,
    Conversation.TOPIC_GENERAL: REGISTRAR,
}
OFFICE = {FINANCE: 'المحاسبة', ACADEMIC: 'الشؤون الأكاديمية', REGISTRAR: 'التسجيل', ADMIN: 'إدارة المدرسة'}
MAX_ATTACHMENT = 3 * 1024 * 1024
NEW_PER_DAY = 5
CONTENT_TYPES = {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp',
                 'pdf': 'application/pdf'}


def topics_for(role):
    if role == ADMIN:
        return [t for t, _ in Conversation.TOPICS]
    return [t for t, r in ROUTE.items() if r == role]


def _clean_text(data, field, limit, label):
    value = str(data.get(field) or '').strip()
    if not value:
        raise ValidationError({'error': f'اكتب {label}.'})
    if len(value) > limit:
        raise ValidationError({'error': f'{label} أطول من المسموح ({limit} حرفاً).'})
    return value


def _clean_attachment(upload):
    """Images or PDF up to 3 MB, checked by content, not only by name."""
    if not upload:
        return None
    if upload.size > MAX_ATTACHMENT:
        raise ValidationError({'error': 'المرفق أكبر من 3 ميجابايت.'})
    ext = upload.name.rsplit('.', 1)[-1].lower() if '.' in upload.name else ''
    if ext not in CONTENT_TYPES:
        raise ValidationError({'error': 'أرفق صورة (JPG أو PNG أو WEBP) أو ملف PDF فقط.'})
    if ext == 'pdf':
        head = upload.read(5)
        upload.seek(0)
        if head != b'%PDF-':
            raise ValidationError({'error': 'ملف PDF غير صالح.'})
    else:
        try:
            forms.ImageField().clean(upload)
        except DjangoValidationError:
            raise ValidationError({'error': 'الصورة غير صالحة.'})
        upload.seek(0)
    return upload


def _add_message(conversation, kind, body, upload=None, user=None):
    msg = ConversationMessage(conversation=conversation, sender_kind=kind, sender_user=user, body=body)
    if upload:
        msg.attachment_name = upload.name[-150:]
        msg.attachment.save(upload.name, upload, save=False)
    msg.save()
    return msg


def _sender_label(msg, conversation):
    if msg.sender_kind == ConversationMessage.FAMILY:
        account = conversation.account
        return account.get_kind_display() if account else 'الأسرة'
    role = get_role(msg.sender_user) if msg.sender_user else None
    return OFFICE.get(role, 'المدرسة')


def _messages(conversation, attachment_url, staff_view=False):
    rows = []
    for m in conversation.messages.select_related('sender_user'):
        row = {
            'id': m.pk, 'mine': None, 'from_school': m.sender_kind == ConversationMessage.STAFF,
            'sender': _sender_label(m, conversation), 'body': m.body, 'created_at': m.created_at,
            'attachment': {'name': m.attachment_name, 'url': attachment_url(m)} if m.attachment else None,
        }
        if staff_view and m.sender_user:
            row['staff_name'] = m.sender_user.get_full_name() or m.sender_user.username
        rows.append(row)
    return rows


def _serve(msg):
    ext = msg.attachment.name.rsplit('.', 1)[-1].lower()
    try:
        handle = msg.attachment.open('rb')
    except FileNotFoundError:
        raise NotFound('المرفق غير موجود.')
    response = FileResponse(handle, content_type=CONTENT_TYPES.get(ext, 'application/octet-stream'))
    response['Content-Disposition'] = f'inline; filename="attachment.{ext}"'
    response['X-Content-Type-Options'] = 'nosniff'
    response['Cache-Control'] = 'private, no-store'
    return response


def _notify_school(conversation):
    school = conversation.school
    if not school.portal_notify_email:
        return
    # The owner always; the stage's manager and the topic's office when they cover the student's stage.
    from .models import Enrollment
    latest = (Enrollment._base_manager.filter(student=conversation.student)
              .order_by('-academic_year__start_date', '-id').values_list('grade_level__school_stage', flat=True).first())
    to = set()
    for profile in StaffProfile.objects.filter(school=school, user__is_active=True,
                                               role__in={ADMIN, STAGE_MANAGER, ROUTE[conversation.topic]}) \
            .select_related('user').prefetch_related('stages'):
        scope = profile.stage_scope()
        if profile.user.email and (scope is None or latest in scope):
            to.add(profile.user.email)
    to = sorted(to)
    if not to:
        return
    from . import emails
    site = emails.site_url()
    emails.send(
        to, f'رسالة جديدة: {conversation.subject}', school=school.name,
        title='رسالة جديدة من ولي أمر',
        paragraphs=['افتح الرسائل في لوحة المدرسة للرد.'],
        facts=[('الطالب', conversation.student.name), ('الموضوع', conversation.get_topic_display()),
               ('العنوان', conversation.subject)],
        button_label='فتح الرسائل', button_url=f'{site}/dashboard/family-messages' if site else '',
    )


# ------------------------------------------------------------- portal side

def _family_can_write(account):
    school = account.school
    if subscriptions.is_read_only(school):
        raise PermissionDenied('لا يمكن إرسال رسائل حالياً. اتصل بالمدرسة.')
    if not school.portal_messages:
        raise PermissionDenied(school.portal_messages_notice or 'أوقفت المدرسة الرسائل حالياً.')


def _family_conversations(account):
    """
    The account's conversations about students it may still see. When the
    school changes a student's parent phone, the old guardian loses that
    student, and with it the conversations about them.
    """
    return Conversation.objects.filter(school=account.school, account=account,
                                       student__in=account_students(account))


def _portal_conversation(account, pk):
    conv = _family_conversations(account).filter(pk=pk).select_related('student', 'account').first()
    if conv is None:
        raise NotFound('المحادثة غير موجودة.')
    return conv


def _portal_row(c):
    return {
        'id': c.pk, 'subject': c.subject, 'topic': c.topic, 'topic_display': c.get_topic_display(),
        'status': c.status, 'status_display': c.get_status_display(), 'unread': c.unread_by_family,
        'student': {'id': c.student_id, 'name': c.student.name}, 'last_message_at': c.last_message_at,
        'office': OFFICE[ROUTE[c.topic]],
    }


def messages_state(account):
    school = account.school
    return {
        'enabled': school.portal_messages and not subscriptions.is_read_only(school),
        'notice': '' if school.portal_messages else school.portal_messages_notice,
        'unread': _family_conversations(account).filter(unread_by_family=True).count(),
        'topics': [{'key': k, 'label': v, 'office': OFFICE[ROUTE[k]]} for k, v in Conversation.TOPICS],
    }


class FamilyWriteThrottle(UserRateThrottle):
    scope = 'portal_messages'
    rate = '40/hour'


class PortalConversationsView(PortalView):
    def get_throttles(self):
        return [FamilyWriteThrottle()] if self.request.method == 'POST' else []

    def get(self, request):
        account = request.portal_account
        convs = _family_conversations(account).select_related('student')
        return Response({'conversations': [_portal_row(c) for c in convs], **messages_state(account)})

    def post(self, request):
        account = request.portal_account
        _family_can_write(account)
        try:
            student_id = int(request.data.get('student'))
        except (TypeError, ValueError):
            raise ValidationError({'error': 'اختر الطالب.'})
        student = _student_of(account, student_id)
        topic = request.data.get('topic')
        if topic not in ROUTE:
            raise ValidationError({'error': 'اختر موضوع الرسالة.'})
        subject = _clean_text(request.data, 'subject', 150, 'عنوان الرسالة')
        body = _clean_text(request.data, 'body', 4000, 'نص الرسالة')
        upload = _clean_attachment(request.FILES.get('attachment'))
        since = timezone.now() - datetime.timedelta(days=1)
        if Conversation.objects.filter(school=account.school, account=account, created_at__gte=since).count() >= NEW_PER_DAY:
            raise ValidationError({'error': f'الحد {NEW_PER_DAY} محادثات جديدة في اليوم. اكتب في محادثة سابقة أو حاول غداً.'})
        with transaction.atomic():
            conv = Conversation.objects.create(school=account.school, student=student, account=account,
                                               topic=topic, subject=subject)
            _add_message(conv, ConversationMessage.FAMILY, body, upload)
        transaction.on_commit(lambda: _notify_school(conv))
        return Response(_portal_row(conv), status=status.HTTP_201_CREATED)


class PortalConversationView(PortalView):
    def get(self, request, pk):
        account = request.portal_account
        conv = _portal_conversation(account, pk)
        if conv.unread_by_family:
            conv.unread_by_family = False
            conv.save(update_fields=['unread_by_family'])
        return Response({
            **_portal_row(conv),
            'messages': _messages(conv, lambda m: f'/api/portal/attachments/{m.pk}/'),
            'can_reply': conv.status != Conversation.STATUS_CLOSED,
            **{k: v for k, v in messages_state(account).items() if k in ('enabled', 'notice')},
        })


class PortalReplyView(PortalView):
    throttle_classes = [FamilyWriteThrottle]

    def post(self, request, pk):
        account = request.portal_account
        _family_can_write(account)
        conv = _portal_conversation(account, pk)
        if conv.status == Conversation.STATUS_CLOSED:
            raise ValidationError({'error': 'أغلقت المدرسة هذه المحادثة. لسؤال آخر ابدأ رسالة جديدة.'})
        body = _clean_text(request.data, 'body', 4000, 'نص الرسالة')
        upload = _clean_attachment(request.FILES.get('attachment'))
        with transaction.atomic():
            _add_message(conv, ConversationMessage.FAMILY, body, upload)
            conv.status = Conversation.STATUS_OPEN
            conv.unread_by_school = True
            conv.last_message_at = timezone.now()
            conv.save(update_fields=['status', 'unread_by_school', 'last_message_at'])
        return Response({'ok': True}, status=status.HTTP_201_CREATED)


class PortalAttachmentView(PortalView):
    def get(self, request, pk):
        account = request.portal_account
        msg = ConversationMessage.objects.filter(
            pk=pk, conversation__in=_family_conversations(account)).first()
        if msg is None or not msg.attachment:
            raise NotFound('المرفق غير موجود.')
        return _serve(msg)


# ------------------------------------------------------------- school side

STAFF_ROLES = (ADMIN, STAGE_MANAGER, FINANCE, ACADEMIC, REGISTRAR)


class StaffMessagesBase(views.APIView):
    permission_classes = [RolePermission]
    role_map = {'*': STAFF_ROLES}

    def visible(self, request):
        return Conversation.objects.filter(school=request.school, topic__in=topics_for(get_role(request.user)))

    def conversation(self, request, pk):
        conv = self.visible(request).select_related('student', 'account').filter(pk=pk).first()
        if conv is None:
            raise NotFound('المحادثة غير موجودة أو ليست من اختصاصك.')
        return conv


def _staff_row(c):
    e = _current_enrollment(c.student)
    return {
        'id': c.pk, 'subject': c.subject, 'topic': c.topic, 'topic_display': c.get_topic_display(),
        'status': c.status, 'status_display': c.get_status_display(), 'unread': c.unread_by_school,
        'student': {'id': c.student_id, 'name': c.student.name, 'grade': e.grade_level.name if e else ''},
        'from': c.account.get_kind_display() if c.account else '',
        'last_message_at': c.last_message_at, 'created_at': c.created_at,
    }


class FamilyMessagesView(StaffMessagesBase):
    def get(self, request):
        convs = self.visible(request).select_related('student', 'account')
        state = request.query_params.get('status') or ''
        if state == 'unread':
            convs = convs.filter(unread_by_school=True)
        elif state in dict(Conversation.STATUSES):
            convs = convs.filter(status=state)
        topic = request.query_params.get('topic')
        if topic:
            convs = convs.filter(topic=topic)
        q = (request.query_params.get('q') or '').strip()
        if q:
            convs = convs.filter(Q(subject__icontains=q) | student_search(q, prefix='student__'))
        role = get_role(request.user)
        return Response({
            'conversations': [_staff_row(c) for c in convs[:200]],
            'topics': [{'key': k, 'label': v} for k, v in Conversation.TOPICS if k in topics_for(role)],
        })


class FamilyMessagesSummaryView(StaffMessagesBase):
    def get(self, request):
        convs = self.visible(request)
        data = {
            'unread': convs.filter(unread_by_school=True).count(),
            'open': convs.filter(status=Conversation.STATUS_OPEN).count(),
        }
        if get_role(request.user) == ADMIN:
            since = timezone.now() - datetime.timedelta(days=30)
            avg = convs.filter(created_at__gte=since, first_reply_at__isnull=False) \
                .aggregate(v=Avg(F('first_reply_at') - F('created_at')))['v']
            data['avg_first_reply_hours'] = round(avg.total_seconds() / 3600, 1) if avg else None
        return Response(data)


class FamilyMessageView(StaffMessagesBase):
    def get(self, request, pk):
        conv = self.conversation(request, pk)
        if conv.unread_by_school:
            conv.unread_by_school = False
            conv.save(update_fields=['unread_by_school'])
        student = conv.student
        e = _current_enrollment(student)
        card = {'id': student.pk, 'name': student.name, 'code': student.student_code,
                'grade': e.grade_level.name if e else '', 'year': e.academic_year.name if e else '',
                'parent_name': student.parent_name, 'parent_phone': student.parent_phone}
        # Whichever guardian wrote is the one to call or alert, not always the first.
        if conv.account and conv.account.kind == PortalAccount.KIND_GUARDIAN:
            card['parent_name'], card['parent_phone'] = guardians.holder(student, conv.account.phone)
        if e is not None and get_role(request.user) in (ADMIN, FINANCE, REGISTRAR):
            card['remaining'] = str(e.totals()['remaining'])
        return Response({
            **_staff_row(conv),
            'student_card': card,
            'messages': _messages(conv, lambda m: f'/api/family-messages/attachments/{m.pk}/', staff_view=True),
            'portal_link': f'/portal/{request.school.slug}/messages/{conv.pk}',
            'all_topics': [{'key': k, 'label': v} for k, v in Conversation.TOPICS],
        })


class FamilyMessageActionView(StaffMessagesBase):
    def post(self, request, pk, action):
        conv = self.conversation(request, pk)
        now = timezone.now()
        if action == 'reply':
            body = _clean_text(request.data, 'body', 4000, 'نص الرد')
            upload = _clean_attachment(request.FILES.get('attachment'))
            with transaction.atomic():
                _add_message(conv, ConversationMessage.STAFF, body, upload, user=request.user)
                conv.status = Conversation.STATUS_ANSWERED
                conv.unread_by_family = True
                conv.last_message_at = now
                conv.first_reply_at = conv.first_reply_at or now
                conv.save()
            if conv.account is not None:
                account, office = conv.account, OFFICE.get(get_role(request.user), 'المدرسة')
                transaction.on_commit(lambda: push.notify(
                    account, conv.school.name, f'رد جديد من {office}: {conv.subject}',
                    f'/portal/{conv.school.slug}/messages/{conv.pk}'))
        elif action == 'close':
            conv.status = Conversation.STATUS_CLOSED
            conv.save(update_fields=['status'])
        elif action == 'reopen':
            conv.status = Conversation.STATUS_OPEN
            conv.save(update_fields=['status'])
        elif action == 'reassign':
            topic = request.data.get('topic')
            if topic not in ROUTE:
                raise ValidationError({'error': 'اختر الموضوع.'})
            conv.topic = topic
            conv.unread_by_school = True
            conv.save(update_fields=['topic', 'unread_by_school'])
        else:
            raise NotFound()
        return Response({'ok': True, 'visible': conv.topic in topics_for(get_role(request.user))})


class FamilyAttachmentView(StaffMessagesBase):
    def get(self, request, pk):
        msg = ConversationMessage.objects.filter(
            pk=pk, conversation__in=self.visible(request)).first()
        if msg is None or not msg.attachment:
            raise NotFound('المرفق غير موجود.')
        return _serve(msg)


class CannedRepliesView(views.APIView):
    permission_classes = [RolePermission]
    role_map = {'get': STAFF_ROLES, 'post': (ADMIN,), 'delete': (ADMIN,)}
    owner_only = 'writes'

    def get(self, request):
        return Response([{'id': r.pk, 'title': r.title, 'body': r.body} for r in CannedReply.objects.all()])

    def post(self, request):
        title = _clean_text(request.data, 'title', 80, 'عنوان الرد')
        body = _clean_text(request.data, 'body', 2000, 'نص الرد')
        r = CannedReply.objects.create(title=title, body=body)
        return Response({'id': r.pk, 'title': r.title, 'body': r.body}, status=status.HTTP_201_CREATED)

    def delete(self, request):
        CannedReply.objects.filter(pk=request.query_params.get('id')).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
