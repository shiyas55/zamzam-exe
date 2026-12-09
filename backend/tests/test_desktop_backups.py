import hashlib
import json
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.contrib.auth.models import Group, Permission
from django.test import TransactionTestCase, override_settings, RequestFactory
from django.utils import timezone
from rest_framework.test import APIClient
from apps.accounts.models import User
from apps.common.models import SystemSettings, UserNote
from apps.customers.models import Customer
from apps.products.models import Product
from apps.routes.models import Route
from apps.orders.models import Order
from apps.orders.services import create_order_service
from apps.payments.services import record_payment_service
from apps.credits.models import CreditTransaction
from apps.desktop.models import BackupConfig, BackupRun
from apps.desktop.backups import snapshot, restore_snapshot, run_backup, run_local_auto_backup, canonical, backup_gate
from apps.desktop.middleware import DesktopBoundaryMiddleware


class DesktopBackupTests(TransactionTestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.override = override_settings(DESKTOP_DATA_DIR=Path(self.temp.name), DESKTOP_WORKSPACE_ID="test-space")
        self.override.enable(); self.addCleanup(self.override.disable)
        self.owner = User.objects.create_user(username="owner", password="StrongOwner!123", role="OWNER")
        self.client = APIClient(); self.client.force_authenticate(self.owner)
        self.cfg = BackupConfig.objects.create(enabled=True, cloud_name="example", api_key="1234")
        self.cfg.set_secret("cloud-secret"); self.cfg.save()

    @staticmethod
    def uploaded(path, **kwargs):
        return {"public_id": kwargs["public_id"], "resource_type": "raw", "type": "authenticated", "bytes": Path(path).stat().st_size}

    def test_hourly_schedule_is_persistent_and_upload_is_protected(self):
        now = timezone.now()
        with patch("apps.desktop.backups.cloudinary.uploader.upload_large", side_effect=self.uploaded) as upload:
            run = run_backup(scheduled=True, now=now)
            self.assertEqual(run.status, "SUCCESS")
            self.assertIsNone(run_backup(scheduled=True, now=now + timedelta(minutes=59)))
            self.assertEqual(run_backup(scheduled=True, now=now + timedelta(hours=1)).status, "SUCCESS")
            self.assertEqual(upload.call_count, 2)
            self.assertEqual(upload.call_args.kwargs["type"], "authenticated")
            self.assertEqual(upload.call_args.kwargs["resource_type"], "raw")
        self.cfg.refresh_from_db()
        self.assertEqual(self.cfg.next_run_at, now + timedelta(hours=2))

    def test_failed_upload_keeps_local_json_and_retries_in_five_minutes(self):
        now = timezone.now()
        with patch("apps.desktop.backups.cloudinary.uploader.upload_large", side_effect=OSError("cloud-secret in provider message")):
            run = run_backup(now=now)
        self.assertEqual(run.status, "FAILED")
        self.assertNotIn("cloud-secret", run.message)
        self.assertTrue((Path(self.temp.name) / "backups" / run.filename).exists())
        self.cfg.refresh_from_db()
        self.assertEqual(self.cfg.next_run_at, now + timedelta(minutes=5))
        self.assertIsNone(self.cfg.last_success_at)

    def test_incomplete_cloud_response_never_counts_as_success(self):
        with patch("apps.desktop.backups.cloudinary.uploader.upload_large", return_value={"public_id": "wrong", "bytes": 0}):
            self.assertEqual(run_backup().status, "FAILED")

    def test_disabled_backup_does_not_upload(self):
        self.cfg.enabled = False; self.cfg.save()
        with patch("apps.desktop.backups.cloudinary.uploader.upload_large") as upload:
            self.assertIsNone(run_backup())
            upload.assert_not_called()

    def test_local_auto_backup_runs_without_cloud_credentials_and_serves_file(self):
        self.cfg.enabled = False; self.cfg.encrypted_secret = ""; self.cfg.save()
        now = timezone.now()
        run = run_local_auto_backup(scheduled=True, now=now)
        self.assertIsNotNone(run)
        self.assertEqual(run.status, "SUCCESS")
        self.assertTrue((Path(self.temp.name) / "backups" / run.filename).exists())
        self.assertIsNone(run_local_auto_backup(scheduled=True, now=now + timedelta(minutes=30)))
        res = self.client.post("/api/v1/desktop/backups/local/")
        self.assertEqual(res.status_code, 201)
        dl = self.client.get(f"/api/v1/desktop/backups/files/{res.data['filename']}/")
        self.assertEqual(dl.status_code, 200)

    def test_concurrent_backup_is_skipped(self):
        with backup_gate:
            self.assertIsNone(run_backup())
        self.assertEqual(BackupRun.objects.count(), 0)

    def test_secrets_are_encrypted_and_never_returned_or_exported(self):
        self.assertNotIn("cloud-secret", self.cfg.encrypted_secret)
        response = self.client.get("/api/v1/desktop/backups/settings/")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["has_secret"])
        self.assertNotIn("encrypted_secret", response.data)
        payload = json.dumps(snapshot())
        self.assertNotIn("cloud-secret", payload)
        self.assertNotIn("desktop.backupconfig", payload)

    def test_manager_and_anonymous_cannot_manage_or_download_backups(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.get("/api/v1/desktop/backups/settings/").status_code, [401, 403])
        manager = User.objects.create_user(username="manager", role="MANAGER")
        self.client.force_authenticate(manager)
        for endpoint in ("settings", "export"):
            self.assertEqual(self.client.get(f"/api/v1/desktop/backups/{endpoint}/").status_code, 403)

    def test_changed_cloud_account_requires_a_new_secret(self):
        response = self.client.put("/api/v1/desktop/backups/settings/", {"enabled": True, "cloud_name": "another", "api_key": "5678"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_round_trip_preserves_decimal_ledger_relationships_and_permissions(self):
        route = Route.objects.create(name="Route one", code="ONE")
        shop = Customer.objects.create(name="Bakery", route=route, credit_limit=Decimal("10000.00"))
        product = Product.objects.create(name="Kubbus", code="KUB", unit_price=Decimal("35.25"))
        order = create_order_service(customer_id=shop.pk, items_data=[{"product_id": product.pk, "quantity": 3}], created_by=self.owner)
        record_payment_service(customer_id=shop.pk, amount=Decimal("5.50"), payment_method="CASH", collected_by=self.owner, order_id=order.pk)
        group = Group.objects.create(name="custom-owner")
        group.permissions.add(Permission.objects.first()); self.owner.groups.add(group)
        shop.refresh_from_db()
        balance = shop.current_balance
        ledger = list(CreditTransaction.objects.order_by("pk").values_list("pk", "amount", "balance_after"))
        before = snapshot()
        Product.objects.filter(pk=product.pk).update(unit_price=Decimal("999.99"))
        User.objects.create_user(username="after-snapshot", role="DRIVER")
        count, safety = restore_snapshot(before)
        self.assertEqual(count, before["record_count"])
        self.assertTrue((Path(self.temp.name) / "backups" / safety).exists())
        self.assertFalse(User.objects.filter(username="after-snapshot").exists())
        self.assertEqual(Product.objects.get(pk=product.pk).unit_price, Decimal("35.25"))
        self.assertEqual(Customer.objects.get(pk=shop.pk).current_balance, balance)
        self.assertEqual(list(CreditTransaction.objects.order_by("pk").values_list("pk", "amount", "balance_after")), ledger)
        self.assertEqual(Order.objects.get(pk=order.pk).items.count(), 1)
        self.assertEqual(User.objects.get(pk=self.owner.pk).groups.first().permissions.count(), 1)
        self.assertEqual(BackupConfig.objects.get(pk=1).get_secret(), "cloud-secret")

    def test_tampered_backup_cannot_change_database(self):
        payload = snapshot(); payload["records"][0]["fields"]["username"] = "tampered"
        with self.assertRaisesRegex(ValueError, "checksum"):
            restore_snapshot(payload)
        self.assertTrue(User.objects.filter(username="owner").exists())

    def test_constraint_failure_rolls_back_the_entire_restore(self):
        route = Route.objects.create(name="Original", code="ONE")
        payload = snapshot()
        broken = {"model": "customers.customer", "pk": "00000000-0000-0000-0000-000000000001", "fields": {"name": "Broken", "route": "00000000-0000-0000-0000-000000000099"}}
        payload["records"].append(broken)
        payload["record_count"] += 1
        payload["sha256"] = hashlib.sha256(canonical(payload["records"])).hexdigest()
        with self.assertRaises(Exception):
            restore_snapshot(payload)
        self.assertTrue(User.objects.filter(pk=self.owner.pk).exists())
        self.assertEqual(Route.objects.get(pk=route.pk).name, "Original")
        self.assertFalse(Customer.objects.filter(name="Broken").exists())

    def test_restore_requires_password_and_confirmation(self):
        self.assertEqual(self.client.post("/api/v1/desktop/backups/restore/", {"confirmation": "RESTORE", "password": "wrong"}).status_code, 400)

    def test_workspace_setup_is_one_time_and_validates_password(self):
        self.assertEqual(self.client.post("/api/v1/desktop/workspace/", {"business_name": "Shop", "username": "new", "password": "StrongPassword!123", "settings_pin": "5678"}).status_code, 409)
        User.objects.all().delete()
        self.client.force_authenticate(None)
        body = {"business_name": "Shop", "username": "new", "password": "12345678", "settings_pin": "5678"}
        self.assertEqual(self.client.post("/api/v1/desktop/workspace/", body).status_code, 400)
        body["password"] = "StrongPassword!123"
        self.assertEqual(self.client.post("/api/v1/desktop/workspace/", body).status_code, 201)
        self.assertEqual(User.objects.get().role, "OWNER")
        self.assertEqual(SystemSettings.get_settings().business_name, "Shop")

    @override_settings(DESKTOP_SESSION_TOKEN="private-capability")
    def test_local_server_rejects_requests_without_desktop_capability(self):
        middleware = DesktopBoundaryMiddleware(lambda request: "allowed")
        factory = RequestFactory()
        self.assertEqual(middleware(factory.get("/api/v1/desktop/workspace/")).status_code, 403)
        self.assertEqual(middleware(factory.get("/", HTTP_X_ZAMZAM_DESKTOP="private-capability")), "allowed")
