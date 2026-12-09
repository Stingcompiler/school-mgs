"""
Demo schools with published profile pages, to show the platform to
prospective schools. Every demo school is labelled «(تجريبية)», its slug
starts with "demo-", and it has no staff accounts.

    manage.py seed_demo_pages            # create or refresh them
    manage.py seed_demo_pages --remove   # unpublish and deactivate them
"""

import io
import math

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.db import transaction
from PIL import Image, ImageDraw

from school import subscriptions
from school.models import Plan, School, SchoolPage
from school.page_views import get_page
from school.seed import seed_school

DEMOS = [
    {
        'slug': 'demo-nilain', 'name': 'مدارس النيلين النموذجية (تجريبية)', 'theme': 'blue',
        'stages': ['kg', 'primary', 'intermediate'], 'colors': ((30, 58, 138), (37, 99, 235)),
        'address': 'الخرطوم بحري', 'founded_year': 2009,
        'tagline': 'تعليم يبدأ من الروضة ويصنع المستقبل',
        'about': 'مدرسة خاصة تقدم تعليماً متكاملاً من رياض الأطفال حتى المرحلة المتوسطة، '
                 'في بيئة آمنة ومحفزة تهتم بالطفل علمياً وتربوياً.\n\n'
                 '(هذه صفحة تجريبية لعرض إمكانيات المنصة.)',
        'highlights': [
            {'title': 'فصول صغيرة', 'text': 'لا يزيد الفصل على 25 طالباً لمتابعة أدق.'},
            {'title': 'لغة إنجليزية من الروضة', 'text': 'منهج مكثف بمعلمين متخصصين.'},
            {'title': 'نشاط وفنون', 'text': 'رسم ومسرح ورياضة أسبوعياً.'},
        ],
        'admissions_open': True, 'admissions_note': 'التسجيل للعام الدراسي الجديد مفتوح حتى نهاية فبراير.',
    },
    {
        'slug': 'demo-gezira', 'name': 'أكاديمية الجزيرة للعلوم (تجريبية)', 'theme': 'green',
        'stages': ['intermediate', 'secondary'], 'colors': ((20, 83, 45), (22, 163, 74)),
        'address': 'ود مدني', 'founded_year': 2001,
        'tagline': 'نحو الشهادة السودانية بثقة',
        'about': 'أكاديمية للمرحلتين المتوسطة والثانوية بمساريها العلمي والأدبي، '
                 'تهتم بالتحضير للشهادة السودانية بمراجعات دورية ومتابعة فردية.\n\n'
                 '(هذه صفحة تجريبية لعرض إمكانيات المنصة.)',
        'highlights': [
            {'title': 'معامل علوم', 'text': 'فيزياء وكيمياء وأحياء بتجارب عملية.'},
            {'title': 'مراجعات الشهادة', 'text': 'امتحانات تجريبية كل شهر.'},
            {'title': 'إرشاد أكاديمي', 'text': 'متابعة لكل طالب واختيار المساق.'},
            {'title': 'تقارير لأولياء الأمور', 'text': 'نتائج كل امتحان أولاً بأول.'},
        ],
        'admissions_open': False, 'admissions_note': '',
    },
    {
        'slug': 'demo-redsea', 'name': 'مدرسة البحر الأحمر الخاصة (تجريبية)', 'theme': 'teal',
        'stages': ['primary'], 'colors': ((19, 78, 74), (13, 148, 136)),
        'address': 'بورتسودان', 'founded_year': 2015,
        'tagline': 'أساس متين لكل طفل',
        'about': 'مدرسة ابتدائية تركز على القراءة والحساب والقيم، مع نقل مدرسي داخل المدينة.\n\n'
                 '(هذه صفحة تجريبية لعرض إمكانيات المنصة.)',
        'highlights': [
            {'title': 'نقل مدرسي', 'text': 'يغطي أحياء بورتسودان الرئيسية.'},
            {'title': 'مكتبة للأطفال', 'text': 'حصة قراءة أسبوعية لكل فصل.'},
        ],
        'admissions_open': True, 'admissions_note': 'مقاعد محدودة للصف الأول.',
    },
]


def _png(image):
    buf = io.BytesIO()
    image.save(buf, 'PNG', optimize=True)
    return ContentFile(buf.getvalue())


def make_logo(dark, main):
    """A round emblem: an open book under a star (no text, so no font is needed)."""
    size = 400
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse((10, 10, size - 10, size - 10), fill=dark)
    d.ellipse((34, 34, size - 34, size - 34), outline=(255, 255, 255, 90), width=6)
    # book
    d.polygon([(200, 260), (95, 225), (95, 140), (200, 175)], fill=(255, 255, 255))
    d.polygon([(200, 260), (305, 225), (305, 140), (200, 175)], fill=(235, 240, 255))
    d.line([(200, 175), (200, 260)], fill=main, width=6)
    # star
    cx, cy, r = 200, 112, 34
    pts = []
    for i in range(10):
        rad = r if i % 2 == 0 else r * 0.45
        a = math.pi / 2 + i * math.pi / 5
        pts.append((cx + rad * math.cos(a), cy - rad * math.sin(a)))
    d.polygon(pts, fill=(250, 204, 21))
    return _png(img)


def make_cover(dark, main):
    """A soft diagonal gradient with faint circles."""
    w, h = 1600, 600
    img = Image.new('RGB', (w, h), dark)
    d = ImageDraw.Draw(img)
    for x in range(w):
        t = x / w
        col = tuple(int(dark[i] * (1 - t) + main[i] * t) for i in range(3))
        d.line([(x, 0), (x, h)], fill=col)
    overlay = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    o = ImageDraw.Draw(overlay)
    for i, (cx, cy, r) in enumerate([(250, 120, 220), (1300, 480, 300), (900, 60, 140), (600, 520, 180)]):
        o.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(255, 255, 255, 40), width=3 + i)
    img = Image.alpha_composite(img.convert('RGBA'), overlay).convert('RGB')
    return _png(img)


class Command(BaseCommand):
    help = 'Create (or refresh) demo schools with published pages; --remove hides them.'

    def add_arguments(self, parser):
        parser.add_argument('--remove', action='store_true', help='Unpublish and deactivate the demo schools.')

    def handle(self, *args, **options):
        if options['remove']:
            for school in School.objects.filter(slug__startswith='demo-'):
                SchoolPage.objects.filter(school=school).update(is_published=False)
                school.is_active = False
                school.save(update_fields=['is_active'])
                self.stdout.write(f'hidden: {school.slug}')
            return

        plan = Plan.objects.filter(includes_page=True, is_active=True).first() or Plan.objects.filter(is_active=True).first()
        for demo in DEMOS:
            with transaction.atomic():
                school, created = School.objects.get_or_create(
                    slug=demo['slug'], defaults={'name': demo['name'], 'address': demo['address']})
                if created:
                    seed_school(school, demo['stages'])
                    subscriptions.start_trial(school, plan, 30)
                school.name, school.address, school.is_active = demo['name'], demo['address'], True
                school.save()
                sub = subscriptions.get_subscription(school)
                if not sub.complimentary:
                    # Demo schools never expire, so their pages stay up.
                    sub.complimentary = True
                    sub.notes = 'مدرسة تجريبية لعرض المنصة'
                    sub.save()

                page = get_page(school)
                for key in ('theme', 'tagline', 'about', 'founded_year', 'highlights', 'admissions_open',
                            'admissions_note', 'address'):
                    setattr(page, key, demo[key])
                page.is_published = True
                page.show_stages = True
                page.show_student_count = False
                page.accept_messages = True
                dark, main = demo['colors']
                for field, maker in (('logo', make_logo), ('cover', make_cover)):
                    old = getattr(page, field)
                    if old:
                        old.storage.delete(old.name)
                    getattr(page, field).save(f'{field}.png', maker(dark, main), save=False)
                page.save()
            self.stdout.write(f"{'created' if created else 'refreshed'}: /s/{school.slug}")
