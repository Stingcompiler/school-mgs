"""
Django signals for automatic business logic.
"""

from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import Student, UniformStatus, BookStatus


@receiver(post_save, sender=Student)
def create_student_statuses(sender, instance, created, **kwargs):
    """Create UniformStatus and BookStatus when a new Student is created."""
    if created:
        UniformStatus.objects.get_or_create(student=instance)
        BookStatus.objects.get_or_create(student=instance)
