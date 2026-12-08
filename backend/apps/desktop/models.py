import base64
import hashlib

from cryptography.fernet import Fernet
from django.conf import settings
from django.db import models


class BackupConfig(models.Model):
    # A fixed primary key makes this a database-enforced singleton.
    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    enabled = models.BooleanField(default=False)
    cloud_name = models.CharField(max_length=100, blank=True)
    api_key = models.CharField(max_length=100, blank=True)
    encrypted_secret = models.TextField(blank=True)
    next_run_at = models.DateTimeField(null=True, blank=True)
    last_success_at = models.DateTimeField(null=True, blank=True)
    consecutive_failures = models.PositiveIntegerField(default=0)

    def cipher(self):
        key = base64.urlsafe_b64encode(hashlib.sha256(settings.SECRET_KEY.encode()).digest())
        return Fernet(key)

    def set_secret(self, value):
        self.encrypted_secret = self.cipher().encrypt(value.encode()).decode()

    def get_secret(self):
        return self.cipher().decrypt(self.encrypted_secret.encode()).decode()


class BackupRun(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True)
    status = models.CharField(max_length=16, default="RUNNING")
    filename = models.CharField(max_length=200, blank=True)
    sha256 = models.CharField(max_length=64, blank=True)
    size_bytes = models.PositiveBigIntegerField(default=0)
    record_count = models.PositiveIntegerField(default=0)
    cloud_public_id = models.CharField(max_length=300, blank=True)
    message = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["-created_at"]
