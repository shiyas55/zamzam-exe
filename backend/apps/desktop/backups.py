"""Consistent, restorable JSON snapshots; the local database remains authoritative."""
import hashlib
import json
import logging
import os
import threading
import uuid
from datetime import datetime, timedelta, timezone as dt_timezone
from pathlib import Path

import cloudinary.uploader
from django.apps import apps
from django.conf import settings
from django.core import serializers
from django.core.management import call_command
from django.db import close_old_connections, connection, transaction
from django.db.migrations.recorder import MigrationRecorder
from django.utils import timezone

from .models import BackupConfig, BackupRun

log = logging.getLogger(__name__)
# All writes enter this gate via middleware. Restore cannot interleave with a bill
# or payment. The desktop server deliberately runs as ONE process with threads.
data_gate = threading.RLock()
backup_gate = threading.Lock()
DOMAIN_APPS = ("accounts", "common", "routes", "products", "customers", "orders",
               "deliveries", "payments", "credits", "reports", "whatsapp")


def business_models():
    return [apps.get_model("auth.Group")] + [
        model for label in DOMAIN_APPS for model in apps.get_app_config(label).get_models()
        if model._meta.label_lower != "accounts.devicesession"
    ]


def schema_version():
    rows = sorted(f"{app}.{name}" for app, name in MigrationRecorder(connection).applied_migrations())
    return hashlib.sha256("\n".join(rows).encode()).hexdigest()


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def snapshot():
    with data_gate, transaction.atomic():
        if connection.vendor == "postgresql":
            with connection.cursor() as cursor:
                cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        records = []
        for model in business_models():
            records.extend(serializers.serialize("python", model.objects.order_by("pk"),
                                                use_natural_foreign_keys=True))
        # JSON encoding turns Decimals/dates/UUIDs into lossless Django values.
        from django.core.serializers.json import DjangoJSONEncoder
        records = json.loads(json.dumps(records, cls=DjangoJSONEncoder))
        # Integration secrets and device sessions do not belong in cloud backups.
        for record in records:
            fields = record["fields"]
            if record["model"] == "common.systemsettings":
                fields["telegram_bot_token"] = ""
                fields["is_telegram_backup_enabled"] = False
        return {
            "format": "zamzam-desktop-json", "version": 1,
            "created_at": timezone.now().isoformat(), "schema": schema_version(),
            "record_count": len(records), "sha256": hashlib.sha256(canonical(records)).hexdigest(),
            "includes_uploaded_files": False, "records": records,
        }


def local_backups_dir():
    root = Path(settings.DESKTOP_DATA_DIR) / "backups"
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    return root


def list_local_backups(limit=30):
    root = local_backups_dir()
    files = sorted(root.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    items = []
    for path in files[:limit]:
        stat = path.stat()
        items.append({
            "filename": path.name,
            "size_bytes": stat.st_size,
            "created_at": datetime.fromtimestamp(stat.st_mtime, tz=dt_timezone.utc).isoformat(),
        })
    return items, len(files)


def save_local_snapshot():
    payload = snapshot()
    root = local_backups_dir()
    name = f"zamzam_{timezone.now():%Y%m%dT%H%M%S}_{uuid.uuid4().hex[:8]}.json"
    target = root / name
    temporary = target.with_suffix(".partial")
    content = canonical(payload)
    try:
        with temporary.open("xb") as stream:
            os.chmod(temporary, 0o600)
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)
    return target, payload, hashlib.sha256(content).hexdigest()


def run_local_auto_backup(*, scheduled=False, now=None):
    """Persist automatic hourly JSON snapshots locally without needing cloud credentials."""
    if not backup_gate.acquire(blocking=False):
        return None
    try:
        now = now or timezone.now()
        root = local_backups_dir()
        if scheduled:
            files = sorted(root.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
            if files:
                newest_at = datetime.fromtimestamp(files[0].stat().st_mtime, tz=dt_timezone.utc)
                if (now - newest_at) < timedelta(hours=1):
                    return None
        path, payload, checksum = save_local_snapshot()
        run = BackupRun.objects.create(
            status="SUCCESS",
            filename=path.name,
            sha256=checksum,
            size_bytes=path.stat().st_size,
            record_count=payload["record_count"],
            completed_at=timezone.now(),
            message="Local automatic JSON backup saved." if scheduled else "Local JSON backup saved on demand.",
        )
        # Retain latest 168 hourly local JSON snapshots automatically.
        all_files = sorted(root.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
        for stale in all_files[168:]:
            stale.unlink(missing_ok=True)
        return run
    finally:
        backup_gate.release()


def run_backup(*, scheduled=False, now=None):
    """One upload at a time. Persistent deadlines survive restarts and sleep."""
    if not backup_gate.acquire(blocking=False):
        return None
    try:
        now = now or timezone.now()
        config, _ = BackupConfig.objects.get_or_create(pk=1)
        if not config.enabled or not config.encrypted_secret:
            return None
        if scheduled and config.next_run_at and config.next_run_at > now:
            return None
        run = BackupRun.objects.create()
        try:
            path, payload, checksum = save_local_snapshot()
            run.filename, run.sha256 = path.name, checksum
            run.size_bytes, run.record_count = path.stat().st_size, payload["record_count"]
            run.save()
            public_id = f"zamzam-backups/{settings.DESKTOP_WORKSPACE_ID}/{path.name}"
            result = cloudinary.uploader.upload_large(
                str(path), resource_type="raw", type="authenticated",
                public_id=public_id, overwrite=False, unique_filename=False,
                cloud_name=config.cloud_name, api_key=config.api_key,
                api_secret=config.get_secret(), secure=True, timeout=60,
                chunk_size=6 * 1024 * 1024,
            )
            if (result.get("public_id") != public_id or result.get("resource_type") != "raw"
                    or result.get("type") != "authenticated" or result.get("bytes") != run.size_bytes):
                raise ValueError("Cloudinary did not confirm a complete protected upload")
            run.status, run.cloud_public_id = "SUCCESS", public_id
            run.message = "JSON backup uploaded to Cloudinary."
            config.last_success_at = now
            config.consecutive_failures = 0
            config.next_run_at = now + timedelta(hours=1)
        except Exception as exc:
            # Provider exceptions may contain URLs or credentials: never expose them.
            log.warning("Cloudinary backup failed (%s)", type(exc).__name__)
            run.status = "FAILED"
            run.message = ("Cloud upload failed. Check credentials, connection and Cloudinary quota. "
                           "Any completed local JSON is kept. Retrying in 5 minutes.")
            config.consecutive_failures += 1
            config.next_run_at = now + timedelta(minutes=5)
        run.completed_at = timezone.now()
        run.save()
        config.save(update_fields=["last_success_at", "consecutive_failures", "next_run_at"])
        # Only remove local files that were confirmed uploaded; preserve failed backups.
        old = list(BackupRun.objects.filter(status="SUCCESS").order_by("-created_at"))[168:]
        for record in old:
            (Path(settings.DESKTOP_DATA_DIR) / "backups" / record.filename).unlink(missing_ok=True)
        return run
    finally:
        backup_gate.release()


def worker(stop):
    BackupRun.objects.filter(status="RUNNING").update(
        status="FAILED", completed_at=timezone.now(), message="Interrupted by shutdown; a new backup will be retried.")
    while not stop.is_set():
        try:
            close_old_connections()
            if apps.get_model("accounts.User").objects.exists():
                run_local_auto_backup(scheduled=True)
                run_backup(scheduled=True)
        except Exception as exc:
            log.warning("Backup scheduler retry (%s)", type(exc).__name__)
        finally:
            close_old_connections()
        stop.wait(30)


def restore_snapshot(payload):
    """Replace, never silently merge or skip records. Roll back on ANY error."""
    if not isinstance(payload, dict) or payload.get("format") != "zamzam-desktop-json" or payload.get("version") != 1:
        raise ValueError("Choose a JSON backup exported by this desktop version.")
    records = payload.get("records")
    if not isinstance(records, list) or payload.get("record_count") != len(records):
        raise ValueError("The backup record count is invalid.")
    if hashlib.sha256(canonical(records)).hexdigest() != payload.get("sha256"):
        raise ValueError("Backup checksum verification failed.")
    allowed = {m._meta.label_lower for m in business_models()}
    if any(not isinstance(r, dict) or r.get("model") not in allowed for r in records):
        raise ValueError("The backup contains an unsupported model.")
    if not any(r["model"] == "accounts.user" and r["fields"].get("is_active") and
               (r["fields"].get("role") == "OWNER" or r["fields"].get("is_superuser")) for r in records):
        raise ValueError("The backup must contain an active owner account.")
    with backup_gate, data_gate:
        if payload.get("schema") != schema_version():
            raise ValueError("This backup needs the same application schema. Use the matching installer first.")
        safety, _, _ = save_local_snapshot()
        config_records = serializers.serialize("json", BackupConfig.objects.all())
        run_records = serializers.serialize("json", BackupRun.objects.all())
        with transaction.atomic():
            call_command("flush", interactive=False, verbosity=0)
            pending = []
            for item in serializers.deserialize("python", records, handle_forward_references=True):
                item.save()
                if item.deferred_fields:
                    pending.append(item)
            for item in pending:
                item.save_deferred_fields()
            for blob in (config_records, run_records):
                for item in serializers.deserialize("json", blob):
                    item.save()
            from django.core.management.color import no_style
            with connection.cursor() as cursor:
                for statement in connection.ops.sequence_reset_sql(no_style(), business_models() + [BackupRun]):
                    cursor.execute(statement)
            connection.check_constraints()
        try:
            from apps.customers.services import reconcile_all_customer_balances
            reconcile_all_customer_balances()
        except Exception:
            pass
        return len(records), safety.name
