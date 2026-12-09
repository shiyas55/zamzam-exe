import json
import threading

from pathlib import Path
from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import close_old_connections, transaction
from django.http import FileResponse, Http404
from django.utils import timezone
from rest_framework import serializers, permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.common.models import SystemSettings
from apps.common.permissions import IsOwner
from .backups import (
    data_gate,
    list_local_backups,
    local_backups_dir,
    restore_snapshot,
    run_backup,
    run_local_auto_backup,
    save_local_snapshot,
)
from .models import BackupConfig, BackupRun


class SetupInput(serializers.Serializer):
    business_name = serializers.CharField(max_length=200)
    username = serializers.RegexField(r"^[\w.@+-]+$", max_length=150)
    password = serializers.CharField(min_length=8, max_length=128, trim_whitespace=False, write_only=True)
    settings_pin = serializers.RegexField(r"^\d{4}$", write_only=True)


class WorkspaceView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response({"needs_setup": not User.objects.exists(), "database": "Local PostgreSQL"})

    def post(self, request):
        form = SetupInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        with data_gate, transaction.atomic():
            if User.objects.exists():
                return Response({"detail": "This workspace is already set up."}, status=409)
            try:
                validate_password(data["password"], User(username=data["username"]))
            except ValidationError as exc:
                return Response({"password": exc.messages}, status=400)
            User.objects.create_user(username=data["username"], password=data["password"],
                                     role="OWNER", is_staff=True, is_superuser=True)
            config = SystemSettings.get_settings()
            config.business_name = data["business_name"]
            config.phone_number = config.email = config.address = ""
            config.settings_pin_code = data["settings_pin"]
            config.is_self_order_enabled = False
            config.save()
        return Response({"detail": "Workspace created. Sign in with your owner account."}, status=201)


class CloudInput(serializers.Serializer):
    enabled = serializers.BooleanField()
    cloud_name = serializers.RegexField(r"^[A-Za-z0-9_-]+$", max_length=100)
    api_key = serializers.RegexField(r"^\d+$", max_length=100)
    api_secret = serializers.CharField(required=False, allow_blank=True, max_length=300, write_only=True)


def backup_status():
    cfg, _ = BackupConfig.objects.get_or_create(pk=1)
    local_files, local_count = list_local_backups(limit=30)
    last_local_at = local_files[0]["created_at"] if local_files else None
    return {
        "enabled": cfg.enabled, "cloud_name": cfg.cloud_name, "api_key": cfg.api_key,
        "has_secret": bool(cfg.encrypted_secret), "interval_minutes": 60,
        "next_run_at": cfg.next_run_at, "last_success_at": cfg.last_success_at,
        "local_auto_enabled": True,
        "local_backup_dir": str(local_backups_dir()),
        "local_backup_count": local_count,
        "last_local_backup_at": last_local_at,
        "local_files": local_files,
        "workspace_id": getattr(settings, "DESKTOP_WORKSPACE_ID", "test"),
        "history": list(BackupRun.objects.values("id", "created_at", "completed_at", "status",
            "filename", "size_bytes", "record_count", "sha256", "message")[:30]),
    }


class CloudSettingsView(APIView):
    permission_classes = [IsOwner]

    def get(self, request):
        return Response(backup_status())

    def put(self, request):
        form = CloudInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        with data_gate, transaction.atomic():
            cfg, _ = BackupConfig.objects.get_or_create(pk=1)
            secret = data.get("api_secret", "")
            changed_account = (cfg.cloud_name, cfg.api_key) != (data["cloud_name"], data["api_key"])
            if data["enabled"] and not secret and (not cfg.encrypted_secret or changed_account):
                return Response({"detail": "Enter the Cloudinary API secret for this account."}, status=400)
            cfg.enabled, cfg.cloud_name, cfg.api_key = data["enabled"], data["cloud_name"], data["api_key"]
            if secret:
                cfg.set_secret(secret)
            elif changed_account:
                cfg.encrypted_secret = ""
            cfg.next_run_at = timezone.now() if cfg.enabled else None
            cfg.save()
        return Response(backup_status())


class UploadBackupView(APIView):
    permission_classes = [IsOwner]

    def post(self, request):
        cfg, _ = BackupConfig.objects.get_or_create(pk=1)
        if not cfg.enabled or not cfg.encrypted_secret:
            return Response({"detail": "Save and enable Cloudinary backup first."}, status=400)
        # Returning promptly avoids browser retries duplicating an expensive upload.
        def task():
            try:
                run_backup()
            finally:
                close_old_connections()
        threading.Thread(target=task, daemon=True, name="manual-cloud-backup").start()
        return Response({"detail": "Backup requested. Check the history for the upload result."}, status=202)


class LocalBackupNowView(APIView):
    permission_classes = [IsOwner]

    def post(self, request):
        run = run_local_auto_backup(scheduled=False)
        if not run:
            return Response({"detail": "A backup is already running. Check history in a few seconds."}, status=409)
        return Response({
            "detail": f"Local JSON backup saved: {run.filename}",
            "filename": run.filename,
            "record_count": run.record_count,
            "size_bytes": run.size_bytes,
        }, status=201)


class DownloadBackupFileView(APIView):
    permission_classes = [IsOwner]

    def get(self, request, filename):
        root = local_backups_dir().resolve()
        candidate = (root / Path(filename).name).resolve()
        if candidate.parent != root or candidate.suffix != ".json" or not candidate.is_file():
            raise Http404("Backup file not found.")
        return FileResponse(candidate.open("rb"), as_attachment=True, filename=candidate.name, content_type="application/json")


class ExportBackupView(APIView):
    permission_classes = [IsOwner]

    def get(self, request):
        path, _, checksum = save_local_snapshot()
        response = FileResponse(path.open("rb"), as_attachment=True, filename=path.name, content_type="application/json")
        response["X-Backup-SHA256"] = checksum
        return response


class RestoreBackupView(APIView):
    permission_classes = [IsOwner]

    def post(self, request):
        if request.data.get("confirmation") != "RESTORE" or not request.user.check_password(request.data.get("password", "")):
            return Response({"detail": "Enter RESTORE and your current owner password."}, status=400)
        upload = request.FILES.get("file")
        if not upload or upload.size > 128 * 1024 * 1024:
            return Response({"detail": "Choose a JSON backup smaller than 128 MB."}, status=400)
        try:
            count, safety = restore_snapshot(json.load(upload))
        except (ValueError, UnicodeError) as exc:
            return Response({"detail": str(exc)}, status=400)
        except Exception:
            return Response({"detail": "Restore failed validation and was rolled back. Your original data is unchanged."}, status=400)
        return Response({"detail": "Restore complete. Sign in using an account from the backup.",
                         "records_restored": count, "safety_backup": safety})


class DisabledLegacyView(APIView):
    permission_classes = [IsOwner]

    def post(self, request):
        return Response({"detail": "Use Settings → Database & backup in this desktop edition."}, status=410)


class LocalMediaView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, path):
        from pathlib import Path
        from django.http import Http404
        root = Path(settings.MEDIA_ROOT).resolve()
        target = (root / path).resolve()
        if not target.is_relative_to(root) or not target.is_file():
            raise Http404
        safe_inline = target.suffix.lower() in {".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf"}
        response = FileResponse(target.open("rb"), as_attachment=not safe_inline, filename=target.name)
        response["X-Content-Type-Options"] = "nosniff"
        response["Cache-Control"] = "private, no-store"
        return response
