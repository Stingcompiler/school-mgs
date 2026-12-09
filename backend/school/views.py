"""
API Views for School Management System.
"""

from rest_framework import viewsets, status, views
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.pagination import PageNumberPagination
from rest_framework.throttling import AnonRateThrottle
from rest_framework_simplejwt.tokens import RefreshToken
from django.contrib.auth import authenticate, get_user_model
from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Q, Sum
from django.db.models.deletion import ProtectedError


from .models import Student, Installment, Receipt, UniformStatus, Result, SubjectResult, ContactMessage
from .serializers import (
    UserSerializer, StudentListSerializer, StudentDetailSerializer, StudentWriteSerializer,
    InstallmentSerializer, ReceiptSerializer, ResultSerializer,
    UniformStatusSerializer, PaymentSerializer, SubjectResultSerializer, ContactMessageSerializer,
    AddSubjectSerializer
)




class LoginView(views.APIView):
    """
    Login view that sets JWT tokens in HttpOnly cookies.
    """
    permission_classes = [AllowAny]
    
    def post(self, request):
        username = request.data.get('username')
        password = request.data.get('password')
        
        if not username or not password:
            return Response(
                {'error': 'Please provide both username and password'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        user = authenticate(username=username, password=password)
        
        if user is None:
            return Response(
                {'error': 'Invalid credentials'},
                status=status.HTTP_401_UNAUTHORIZED
            )
        
        if not user.is_superuser:
            return Response(
                {'error': 'Access denied. Admin only.'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        # Generate tokens
        refresh = RefreshToken.for_user(user)
        access = refresh.access_token
        
        response = Response({
            'message': 'Login successful',
            'user': UserSerializer(user).data
        })
        
        # Set HttpOnly cookies
        response.set_cookie(
            key=settings.ACCESS_TOKEN_COOKIE,
            value=str(access),
            httponly=True,
            secure=settings.SIMPLE_JWT.get('AUTH_COOKIE_SECURE', False),
            samesite=settings.SIMPLE_JWT.get('AUTH_COOKIE_SAMESITE', 'Lax'),
            max_age=settings.SIMPLE_JWT['ACCESS_TOKEN_LIFETIME'].total_seconds()
        )
        response.set_cookie(
            key=settings.REFRESH_TOKEN_COOKIE,
            value=str(refresh),
            httponly=True,
            secure=settings.SIMPLE_JWT.get('AUTH_COOKIE_SECURE', False),
            samesite=settings.SIMPLE_JWT.get('AUTH_COOKIE_SAMESITE', 'Lax'),
            max_age=settings.SIMPLE_JWT['REFRESH_TOKEN_LIFETIME'].total_seconds()
        )
        
        return response


class LogoutView(views.APIView):
    """
    Logout view that clears JWT cookies.
    """
    permission_classes = [AllowAny]
    
    def post(self, request):
        response = Response({'message': 'Logged out successfully'})
        response.delete_cookie(settings.ACCESS_TOKEN_COOKIE)
        response.delete_cookie(settings.REFRESH_TOKEN_COOKIE)
        return response


class MeView(views.APIView):
    """
    Get current authenticated user info.
    """
    permission_classes = [IsAuthenticated]
    
    def get(self, request):
        return Response(UserSerializer(request.user).data)


class RefreshTokenView(views.APIView):
    """
    Refresh access token using refresh token from cookie.
    """
    permission_classes = [AllowAny]
    
    def post(self, request):
        refresh_token = request.COOKIES.get(settings.REFRESH_TOKEN_COOKIE)
        
        if not refresh_token:
            return Response(
                {'error': 'Refresh token not found'},
                status=status.HTTP_401_UNAUTHORIZED
            )
        
        try:
            refresh = RefreshToken(refresh_token)
            # A refresh token lives for days: re-check that the account is
            # still allowed in, so disabling a user actually ends the session.
            user = get_user_model().objects.filter(
                id=refresh.get(settings.SIMPLE_JWT.get('USER_ID_CLAIM', 'user_id'))
            ).first()
            if user is None or not user.is_active or not user.is_superuser:
                raise ValueError('account no longer allowed')
            access = refresh.access_token
            
            response = Response({'message': 'Token refreshed'})
            response.set_cookie(
                key=settings.ACCESS_TOKEN_COOKIE,
                value=str(access),
                httponly=True,
                secure=settings.SIMPLE_JWT.get('AUTH_COOKIE_SECURE', False),
                samesite=settings.SIMPLE_JWT.get('AUTH_COOKIE_SAMESITE', 'Lax'),
                max_age=settings.SIMPLE_JWT['ACCESS_TOKEN_LIFETIME'].total_seconds()
            )
            return response
        except Exception:
            return Response(
                {'error': 'Invalid refresh token'},
                status=status.HTTP_401_UNAUTHORIZED
            )


class OptionalPagination(PageNumberPagination):
    """
    Paginates only when the client asks for a page (?page=N&limit=M), so
    callers that expect the full list as a plain array keep working.
    """
    page_size = 10
    page_size_query_param = 'limit'
    max_page_size = 100

    def paginate_queryset(self, queryset, request, view=None):
        if self.page_query_param not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view)


class ContactMessageThrottle(AnonRateThrottle):
    """Limits anonymous contact-form submissions per IP."""
    rate = '10/hour'


class StudentViewSet(viewsets.ModelViewSet):
    """
    ViewSet for Student CRUD operations.
    """
    permission_classes = [IsAuthenticated]
    queryset = Student.objects.all()
    pagination_class = OptionalPagination

    def destroy(self, request, *args, **kwargs):
        """
        Refuse to delete a student who has financial or academic history.
        A student record created by mistake (no payments, no subject
        scores) can still be removed.
        """
        student = self.get_object()
        has_history = (
            student.installments.exists()
            or student.receipts.exists()
            or SubjectResult.objects.filter(result__student=student).exists()
        )
        if has_history:
            return Response(
                {'error': 'لا يمكن حذف طالب له مدفوعات أو درجات مسجلة.'},
                status=status.HTTP_409_CONFLICT
            )
        try:
            with transaction.atomic():
                Result.objects.filter(student=student).delete()
                student.delete()
        except ProtectedError:
            return Response(
                {'error': 'لا يمكن حذف طالب له مدفوعات أو درجات مسجلة.'},
                status=status.HTTP_409_CONFLICT
            )
        return Response(status=status.HTTP_204_NO_CONTENT)
    
    def get_serializer_class(self):
        if self.action == 'retrieve':
            return StudentDetailSerializer
        if self.action in ['create', 'update', 'partial_update']:
            return StudentWriteSerializer
        return StudentListSerializer
    
    def get_queryset(self):
        queryset = Student.objects.select_related(
            'uniform_status', 'book_status', 'result'
        ).prefetch_related('result__subjects').all()
        
        # Search functionality
        search = self.request.query_params.get('search', None)
        if search:
            queryset = queryset.filter(
                Q(name__icontains=search) |
                Q(student_code__icontains=search) |
                Q(parent_name__icontains=search)
            )
        
        # Filter by academic level
        level = self.request.query_params.get('level', None)
        if level:
            queryset = queryset.filter(academic_level=level)
        
        # Filter by specialization
        spec = self.request.query_params.get('specialization', None)
        if spec:
            queryset = queryset.filter(specialization=spec)
        
        return queryset


class InstallmentViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Read-only view of installments. Payments are recorded only through
    PaymentView so that every installment has exactly one receipt.
    """
    permission_classes = [IsAuthenticated]
    serializer_class = InstallmentSerializer
    queryset = Installment.objects.all()
    
    def get_queryset(self):
        queryset = Installment.objects.select_related('student').all()
        
        student_id = self.request.query_params.get('student', None)
        if student_id:
            queryset = queryset.filter(student_id=student_id)
        
        return queryset


class ReceiptViewSet(viewsets.ReadOnlyModelViewSet):
    """
    ViewSet for Receipt (read-only).
    """
    permission_classes = [IsAuthenticated]
    serializer_class = ReceiptSerializer
    queryset = Receipt.objects.all()
    
    def get_queryset(self):
        queryset = Receipt.objects.select_related('student', 'installment').all()
        
        student_id = self.request.query_params.get('student', None)
        if student_id:
            queryset = queryset.filter(student_id=student_id)
        
        return queryset


class ResultViewSet(viewsets.ModelViewSet):
    """
    ViewSet for Result operations.
    """
    permission_classes = [IsAuthenticated]
    serializer_class = ResultSerializer
    queryset = Result.objects.all()
    
    def get_queryset(self):
        queryset = Result.objects.select_related('student').all()
        
        student_id = self.request.query_params.get('student', None)
        if student_id:
            queryset = queryset.filter(student_id=student_id)
        
        return queryset

    @action(detail=False, methods=['post'])
    def add_subject(self, request):
        serializer = AddSubjectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            student = Student.objects.get(id=data['student_id'])
        except Student.DoesNotExist:
            return Response(
                {'error': 'Student not found'},
                status=status.HTTP_404_NOT_FOUND
            )

        try:
            with transaction.atomic():
                result, _ = Result.objects.get_or_create(student=student)
                SubjectResult.objects.create(
                    result=result,
                    subject_name=data['subject_name'],
                    score=data['score']
                )
        except IntegrityError:
            return Response(
                {'error': 'هذه المادة مسجلة مسبقاً لهذا الطالب.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        result.refresh_from_db()
        return Response(
            ResultSerializer(result).data,
            status=status.HTTP_201_CREATED
        )


class PaymentView(views.APIView):
    """
    Create a payment: creates Installment + auto-generates Receipt.
    """
    permission_classes = [IsAuthenticated]
    
    def post(self, request):
        serializer = PaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        
        data = serializer.validated_data

        try:
            # One transaction: an installment never exists without its receipt.
            with transaction.atomic():
                # Lock the student row so two simultaneous payments cannot
                # both compute the same running total.
                student = Student.objects.select_for_update().get(id=data['student_id'])

                installment = Installment.objects.create(
                    student=student,
                    installment_number=data['installment_number'],
                    amount=data['amount']
                )

                receipt = Receipt.objects.create(
                    student=student,
                    installment=installment,
                    amount=installment.amount,
                    total_paid=student.total_paid,
                    remaining_amount=student.remaining_amount
                )
        except IntegrityError:
            return Response(
                {'error': f"القسط رقم {data['installment_number']} مدفوع مسبقاً لهذا الطالب."},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Check if uniform/books were unlocked
        uniform_unlocked = installment.installment_number == 1 and installment.amount >= 100000
        books_unlocked = installment.installment_number == 1 and installment.amount >= 100000
        
        return Response({
            'message': 'Payment recorded successfully',
            'installment': InstallmentSerializer(installment).data,
            'receipt': ReceiptSerializer(receipt).data,
            'uniform_unlocked': uniform_unlocked,
            'books_unlocked': books_unlocked
        }, status=status.HTTP_201_CREATED)


class DashboardStatsView(views.APIView):
    """
    Get dashboard statistics.
    """
    permission_classes = [IsAuthenticated]
    
    def get(self, request):
        total_students = Student.objects.count()
        total_uniforms_delivered = UniformStatus.objects.filter(is_delivered=True).count()
        total_payments = Installment.objects.count()
        
        # Students by level
        students_by_level = {}
        for level in [1, 2, 3]:
            students_by_level[f'level_{level}'] = Student.objects.filter(academic_level=level).count()
        
        # Recent payments
        recent_payments = Installment.objects.select_related('student').order_by('-created_at')[:5]
        
        # Messages stats
        unread_messages = ContactMessage.objects.filter(is_read=False).count()
        recent_messages = ContactMessage.objects.order_by('-created_at')[:5]
        
        return Response({
            'total_students': total_students,
            'total_uniforms_delivered': total_uniforms_delivered,
            'total_payments': total_payments,
            'total_collected': Installment.objects.aggregate(total=Sum('amount'))['total'] or 0,
            'students_by_level': students_by_level,
            'recent_payments': InstallmentSerializer(recent_payments, many=True).data,
            'unread_messages': unread_messages,
            'recent_messages': ContactMessageSerializer(recent_messages, many=True).data
        })


class ContactMessageViewSet(viewsets.ModelViewSet):
    """
    ViewSet for Contact Messages.
    Public can POST (create), Admin can GET/PATCH (list, retrieve, update).
    """
    queryset = ContactMessage.objects.all()
    serializer_class = ContactMessageSerializer
    
    def get_permissions(self):
        if self.action == 'create':
            return [AllowAny()]
        return [IsAuthenticated()]

    def get_throttles(self):
        if self.action == 'create':
            return [ContactMessageThrottle()]
        return []
    
    def get_queryset(self):
        queryset = ContactMessage.objects.all()
        
        # Filter by read status
        is_read = self.request.query_params.get('is_read', None)
        if is_read is not None:
            queryset = queryset.filter(is_read=is_read.lower() == 'true')
        
        return queryset
