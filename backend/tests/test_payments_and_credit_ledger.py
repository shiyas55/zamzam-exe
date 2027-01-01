from decimal import Decimal
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase
from apps.accounts.models import User
from apps.routes.models import Route, Driver
from apps.customers.models import Customer
from apps.products.models import Product
from apps.orders.services import create_order_service
from apps.deliveries.services import complete_delivery_service
from apps.payments.services import record_payment_service
from apps.payments.models import Payment
from apps.credits.models import CreditTransaction
from apps.credits.services import record_opening_balance_service

class PaymentAndCreditLedgerTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            username="owner", password="password", role=User.Role.OWNER
        )
        self.driver_user = User.objects.create_user(
            username="driver", password="password", role=User.Role.DRIVER
        )
        self.route = Route.objects.create(name="Pandikkad", code="PKD")
        self.driver = Driver.objects.create(
            user=self.driver_user,
            assigned_route=self.route,
            phone_number="9847111111"
        )
        self.shop = Customer.objects.create(
            name="ABC Bakery",
            phone="9847100000",
            address="Pandikkad",
            route=self.route,
            credit_limit=Decimal("10000.00")
        )
        self.product = Product.objects.create(
            name="Kubbus",
            code="KUB",
            unit_price=Decimal("35.00")
        )

    def test_complete_credit_ledger_lifecycle(self):
        """
        Tests the exact business lifecycle required:
        Opening balance +3000
        Credit sale (order delivery) +1400 (40 * 35.00)
        Cash payment -500
        GPay payment -300
        Current balance: 3600
        Verify all transactions exist in ledger with proper snapshot balances!
        """
        # 1. Opening Balance +3000.00
        record_opening_balance_service(
            customer=self.shop,
            opening_balance=Decimal("3000.00"),
            recorded_by=self.owner
        )
        self.shop.refresh_from_db()
        self.assertEqual(self.shop.current_balance, Decimal("3000.00"))

        # 2. Order for 40 Kubbus = 1400.00
        order = create_order_service(
            customer_id=self.shop.id,
            items_data=[{"product_id": self.product.id, "quantity": 40}],
            driver_id=self.driver.id,
            created_by=self.owner,
        )
        self.assertEqual(order.total_amount, Decimal("1400.00"))

        # Complete delivery -> triggers credit sale
        complete_delivery_service(
            delivery_id=order.delivery.id,
            recipient_name="Shop Keeper",
            user=self.driver_user
        )

        self.shop.refresh_from_db()
        # 3000 + 1400 = 4400.00
        self.assertEqual(self.shop.current_balance, Decimal("4400.00"))

        # 3. Cash Payment -500.00
        pay_cash = record_payment_service(
            customer_id=self.shop.id,
            amount=Decimal("500.00"),
            payment_method=Payment.Method.CASH,
            collected_by=self.driver_user,
            order_id=order.id
        )
        self.shop.refresh_from_db()
        # 4400 - 500 = 3900.00
        self.assertEqual(self.shop.current_balance, Decimal("3900.00"))

        # 4. GPay Payment -300.00
        pay_gpay = record_payment_service(
            customer_id=self.shop.id,
            amount=Decimal("300.00"),
            payment_method=Payment.Method.GPAY_UPI,
            collected_by=self.driver_user,
            order_id=order.id,
            reference_number="UPI-REF-998877"
        )
        self.shop.refresh_from_db()
        # 3900 - 300 = 3600.00
        self.assertEqual(self.shop.current_balance, Decimal("3600.00"))

        # Verify Credit Ledger Entries
        entries = CreditTransaction.objects.filter(customer=self.shop).order_by("created_at")
        self.assertEqual(entries.count(), 4)

        # Check entry types and snapshot balance_after values
        e1, e2, e3, e4 = list(entries)
        self.assertEqual(e1.transaction_type, CreditTransaction.TransactionType.OPENING_BALANCE)
        self.assertEqual(e1.balance_after, Decimal("3000.00"))

        self.assertEqual(e2.transaction_type, CreditTransaction.TransactionType.CREDIT_SALE)
        self.assertEqual(e2.balance_after, Decimal("4400.00"))

        self.assertEqual(e3.transaction_type, CreditTransaction.TransactionType.CASH_PAYMENT)
        self.assertEqual(e3.balance_after, Decimal("3900.00"))

        self.assertEqual(e4.transaction_type, CreditTransaction.TransactionType.GPAY_PAYMENT)
        self.assertEqual(e4.balance_after, Decimal("3600.00"))

    def test_payment_endpoint_via_api(self):
        self.client.force_authenticate(user=self.driver_user)
        url = reverse("api_v1:payment-list")
        res = self.client.post(url, {
            "customer_id": str(self.shop.id),
            "amount": "250.00",
            "payment_method": "CASH",
            "notes": "Collected cash",
        })
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Decimal(res.data["amount"]), Decimal("250.00"))

    def test_dynamic_order_creation_and_balance_update(self):
        """
        Verify that order entry dynamically updates customer balance,
        order edit updates by delta, and payment collection reduces balance.
        """
        self.client.force_authenticate(user=self.owner)

        # 1. Initially shop has 0 balance
        self.assertEqual(self.shop.current_balance, Decimal("0.00"))

        # 2. Enter order for 20 Kubbus (20 * 35.00 = 700.00)
        order_res = self.client.post("/api/v1/orders/", {
            "customer_id": str(self.shop.id),
            "order_date": "2026-10-05",
            "items": [{"product_id": str(self.product.id), "quantity": 20}],
            "notes": "Daily order"
        }, format="json")
        self.assertEqual(order_res.status_code, status.HTTP_201_CREATED)
        order_id = order_res.data["id"]

        # Shop balance must be dynamically 700.00
        self.shop.refresh_from_db()
        self.assertEqual(self.shop.current_balance, Decimal("700.00"))

        # Verify Customer API returns 700.00
        cust_res = self.client.get(f"/api/v1/customers/{self.shop.id}/")
        self.assertEqual(cust_res.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(cust_res.data["current_balance"]), Decimal("700.00"))

        # 3. Edit order to 30 Kubbus (30 * 35.00 = 1050.00, delta = +350.00)
        edit_res = self.client.patch(f"/api/v1/orders/{order_id}/", {
            "items": [{"product_id": str(self.product.id), "quantity": 30}]
        }, format="json")
        self.assertEqual(edit_res.status_code, status.HTTP_200_OK)

        self.shop.refresh_from_db()
        self.assertEqual(self.shop.current_balance, Decimal("1050.00"))

        # 4. Record payment for 400.00
        pay_res = self.client.post(reverse("api_v1:payment-list"), {
            "customer_id": str(self.shop.id),
            "amount": "400.00",
            "payment_method": "CASH",
            "notes": "Collected cash"
        })
        self.assertEqual(pay_res.status_code, status.HTTP_201_CREATED)

        self.shop.refresh_from_db()
        self.assertEqual(self.shop.current_balance, Decimal("650.00"))

        # 5. Delete order -> balance reduces by 1050.00, becomes -400.00 (advance)
        del_res = self.client.delete(f"/api/v1/orders/{order_id}/")
        self.assertEqual(del_res.status_code, status.HTTP_204_NO_CONTENT)

        self.shop.refresh_from_db()
        self.assertEqual(self.shop.current_balance, Decimal("-400.00"))

    def test_set_balance_allowed_only_before_first_order_and_locked_after(self):
        self.client.force_authenticate(user=self.owner)

        # Before any order exists, has_orders is False and Previous Due can be edited repeatedly
        customer_res = self.client.get(f"/api/v1/customers/{self.shop.id}/")
        self.assertEqual(customer_res.status_code, status.HTTP_200_OK)
        self.assertFalse(customer_res.data["has_orders"])

        res1 = self.client.post(f"/api/v1/customers/{self.shop.id}/set-balance/", {
            "balance": "150.00",
            "date": "2026-10-05",
        }, format="json")
        self.assertEqual(res1.status_code, status.HTTP_200_OK)

        res2 = self.client.post(f"/api/v1/customers/{self.shop.id}/set-balance/", {
            "balance": "225.00",
            "date": "2026-10-05",
        }, format="json")
        self.assertEqual(res2.status_code, status.HTTP_200_OK)

        balances = self.client.get("/api/v1/customers/balances-for-date/?date=2026-10-05")
        self.assertEqual(balances.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(balances.data[str(self.shop.id)]), Decimal("225.00"))

        # Create the customer's first order and record Cash + GPay payments
        order_res = self.client.post("/api/v1/orders/", {
            "customer_id": str(self.shop.id),
            "order_date": "2026-10-05",
            "items": [{"product_id": str(self.product.id), "quantity": 10}],
            "notes": "Initial order"
        }, format="json")
        self.assertEqual(order_res.status_code, status.HTTP_201_CREATED)
        order_id = order_res.data["id"]

        self.client.post("/api/v1/payments/sync-daily-payment/", {
            "customer_id": str(self.shop.id),
            "date": "2026-10-05",
            "cash_amount": "120.00",
            "gpay_amount": "80.00",
            "order_id": order_id,
        }, format="json")

        detail = self.client.get(f"/api/v1/orders/{order_id}/")
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(detail.data["previous_balance"]), Decimal("225.00"))
        self.assertEqual(Decimal(detail.data["paid_cash"]), Decimal("120.00"))
        self.assertEqual(Decimal(detail.data["paid_gpay"]), Decimal("80.00"))
        self.assertEqual(Decimal(detail.data["paid_amount"]), Decimal("200.00"))

        # Now has_orders is True and editing Previous Due must be rejected with 400
        customer_after = self.client.get(f"/api/v1/customers/{self.shop.id}/")
        self.assertEqual(customer_after.status_code, status.HTTP_200_OK)
        self.assertTrue(customer_after.data["has_orders"])

        blocked = self.client.post(f"/api/v1/customers/{self.shop.id}/set-balance/", {
            "balance": "500.00",
            "date": "2026-10-05",
        }, format="json")
        self.assertEqual(blocked.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("locked", blocked.data["detail"].lower())

    def test_deleted_order_does_not_reduce_next_day_opening_balance(self):
        """Deleting an order must not double-subtract its amount from future opening balances."""
        self.client.force_authenticate(user=self.owner)

        # Dec 8: Set opening balance = 1500.00 (no orders yet)
        res = self.client.post(f"/api/v1/customers/{self.shop.id}/set-balance/", {
            "balance": "1500.00",
            "date": "2026-12-08",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        # Dec 9: Create order of 20 * 35 = 700.00, then delete it
        order_res = self.client.post("/api/v1/orders/", {
            "customer_id": str(self.shop.id),
            "order_date": "2026-12-09",
            "items": [{"product_id": str(self.product.id), "quantity": 20}],
        }, format="json")
        self.assertEqual(order_res.status_code, status.HTTP_201_CREATED)
        order_id = order_res.data["id"]

        del_res = self.client.delete(f"/api/v1/orders/{order_id}/")
        self.assertEqual(del_res.status_code, status.HTTP_204_NO_CONTENT)

        self.shop.refresh_from_db()
        self.assertEqual(self.shop.current_balance, Decimal("1500.00"))

        # Dec 8, Dec 9, Dec 10 opening balances must ALL be 1500.00 (never 1500 - 700 = 800)
        for day in ("2026-12-08", "2026-12-09", "2026-12-10"):
            bal = self.client.get(f"/api/v1/customers/balances-for-date/?date={day}")
            self.assertEqual(bal.status_code, status.HTTP_200_OK)
            self.assertEqual(Decimal(bal.data[str(self.shop.id)]), Decimal("1500.00"), f"Mismatch on {day}")

        # Verify clean deletion leaves no orphaned CREDIT_SALE or ghost deletion ADJUSTMENT
        self.assertEqual(
            CreditTransaction.objects.filter(customer=self.shop, transaction_type=CreditTransaction.TransactionType.CREDIT_SALE, reference_order__isnull=True).count(),
            0,
        )
        self.assertFalse(
            CreditTransaction.objects.filter(customer=self.shop, notes__icontains="was deleted").exists()
        )

    def test_deleting_earlier_order_shifts_later_order_balance_and_preserves_carryover(self):
        """Deleting an earlier order when later orders exist must shift later balance_after and keep balances exact."""
        self.client.force_authenticate(user=self.owner)
        self.client.post(f"/api/v1/customers/{self.shop.id}/set-balance/", {
            "balance": "1500.00",
            "date": "2026-12-08",
        }, format="json")

        o1 = self.client.post("/api/v1/orders/", {
            "customer_id": str(self.shop.id),
            "order_date": "2026-12-09",
            "items": [{"product_id": str(self.product.id), "quantity": 20}],  # 700.00
        }, format="json").data["id"]

        o2 = self.client.post("/api/v1/orders/", {
            "customer_id": str(self.shop.id),
            "order_date": "2026-12-10",
            "items": [{"product_id": str(self.product.id), "quantity": 10}],  # 350.00
        }, format="json").data["id"]

        self.assertEqual(self.client.delete(f"/api/v1/orders/{o1}/").status_code, status.HTTP_204_NO_CONTENT)
        self.shop.refresh_from_db()
        self.assertEqual(self.shop.current_balance, Decimal("1850.00"))

        o2_tx = CreditTransaction.objects.get(reference_order_id=o2, transaction_type=CreditTransaction.TransactionType.CREDIT_SALE)
        self.assertEqual(o2_tx.balance_after, Decimal("1850.00"))
        self.assertEqual(o2_tx.balance_before, Decimal("1500.00"))

        for day, expected in [
            ("2026-12-08", "1500.00"),
            ("2026-12-09", "1500.00"),
            ("2026-12-10", "1500.00"),
            ("2026-12-11", "1850.00"),
        ]:
            bal = self.client.get(f"/api/v1/customers/balances-for-date/?date={day}")
            self.assertEqual(Decimal(bal.data[str(self.shop.id)]), Decimal(expected), f"Mismatch on {day}")

    def test_edit_order_blocks_customer_change_and_syncs_item_expense_changes(self):
        """Editing an order rejects switching customer_id and keeps ledger accurate on item/discount edits."""
        self.client.force_authenticate(user=self.owner)
        other_shop = Customer.objects.create(name="Other Shop", phone="9847100001", address="Town", route=self.route)

        o_res = self.client.post("/api/v1/orders/", {
            "customer_id": str(self.shop.id),
            "order_date": "2026-12-09",
            "items": [{"product_id": str(self.product.id), "quantity": 10}],  # 350.00
        }, format="json")
        self.assertEqual(o_res.status_code, status.HTTP_201_CREATED)
        order_id = o_res.data["id"]

        bad_patch = self.client.patch(f"/api/v1/orders/{order_id}/", {
            "customer_id": str(other_shop.id),
        }, format="json")
        self.assertEqual(bad_patch.status_code, status.HTTP_400_BAD_REQUEST)

        ok_patch = self.client.patch(f"/api/v1/orders/{order_id}/", {
            "items": [{"product_id": str(self.product.id), "quantity": 15}],
            "shop_expense": "25.00",  # 525 - 25 = 500.00
        }, format="json")
        self.assertEqual(ok_patch.status_code, status.HTTP_200_OK)

        self.shop.refresh_from_db()
        other_shop.refresh_from_db()
        self.assertEqual(self.shop.current_balance, Decimal("500.00"))
        self.assertEqual(other_shop.current_balance, Decimal("0.00"))
        bal = self.client.get("/api/v1/customers/balances-for-date/?date=2026-12-10")
        self.assertEqual(Decimal(bal.data[str(self.shop.id)]), Decimal("500.00"))

    def test_new_customer_opening_balance_and_payment_reversal_carryover(self):
        """New shop with opening_balance shows Pre Due before first order; payment reversal restores next-day due."""
        from django.utils import timezone
        import datetime
        self.client.force_authenticate(user=self.owner)

        cust_res = self.client.post("/api/v1/customers/", {
            "name": "Fresh Shop",
            "phone": "9847100099",
            "address": "Main Rd",
            "route": str(self.route.id),
            "opening_balance": "1250.00",
        }, format="json")
        self.assertEqual(cust_res.status_code, status.HTTP_201_CREATED)
        cust_id = cust_res.data["id"]

        today = timezone.localdate()
        tomorrow = today + datetime.timedelta(days=1)

        bal_today = self.client.get(f"/api/v1/customers/balances-for-date/?date={today.isoformat()}")
        self.assertEqual(Decimal(bal_today.data[cust_id]), Decimal("1250.00"))

        pay_res = self.client.post("/api/v1/payments/", {
            "customer_id": cust_id,
            "amount": "250.00",
            "payment_method": "CASH",
        }, format="json")
        self.assertEqual(pay_res.status_code, status.HTTP_201_CREATED)
        pay_id = pay_res.data["id"]

        bal_tmrw = self.client.get(f"/api/v1/customers/balances-for-date/?date={tomorrow.isoformat()}")
        self.assertEqual(Decimal(bal_tmrw.data[cust_id]), Decimal("1000.00"))

        rev_res = self.client.post(f"/api/v1/payments/{pay_id}/reverse/", {"reason": "Wrong entry"}, format="json")
        self.assertEqual(rev_res.status_code, status.HTTP_200_OK)

        bal_tmrw_after = self.client.get(f"/api/v1/customers/balances-for-date/?date={tomorrow.isoformat()}")
        self.assertEqual(Decimal(bal_tmrw_after.data[cust_id]), Decimal("1250.00"))

    def test_legacy_deleted_order_adjustment_still_computes_exact_carryover(self):
        """Old backups containing orphaned CREDIT_SALE + 'Order #... was deleted' still produce exact carryover."""
        import datetime, zoneinfo
        from django.utils import timezone
        self.client.force_authenticate(user=self.owner)
        kolkata = zoneinfo.ZoneInfo("Asia/Kolkata")

        self.client.post(f"/api/v1/customers/{self.shop.id}/set-balance/", {
            "balance": "1500.00",
            "date": "2026-12-08",
        }, format="json")
        CreditTransaction.objects.create(
            customer=self.shop,
            transaction_type=CreditTransaction.TransactionType.CREDIT_SALE,
            amount=Decimal("900.00"),
            balance_after=Decimal("2400.00"),
            notes="Credit sale for order #ORD-20261209-9999",
            created_at=timezone.make_aware(datetime.datetime(2026, 12, 9, 14, 0), kolkata),
        )
        CreditTransaction.objects.create(
            customer=self.shop,
            transaction_type=CreditTransaction.TransactionType.ADJUSTMENT,
            amount=Decimal("-900.00"),
            balance_after=Decimal("1500.00"),
            notes="Order #ORD-20261209-9999 was deleted",
            created_at=timezone.make_aware(datetime.datetime(2026, 12, 9, 22, 0), kolkata),
        )

        bal = self.client.get("/api/v1/customers/balances-for-date/?date=2026-12-10")
        self.assertEqual(Decimal(bal.data[str(self.shop.id)]), Decimal("1500.00"))

    def test_unified_pre_due_across_all_views_after_payment_swap_and_same_day_edit(self):
        """
        Regression test for:
        1) sync_daily_payment switching Cash <-> GPay in one save (corrupted current_balance on 12 shops)
        2) Same-day payment recorded before order update (distorted Order.previous_balance vs Fast Wholesale Entry)
        3) Signed advance carryover (-160.00) & reconcile_all_customer_balances() self-healing.
        """
        from apps.customers.services import reconcile_all_customer_balances
        self.client.force_authenticate(user=self.owner)

        # Day 1 (Dec 25): Opening 1582.00 + Bill 833.00 -> 2415.00
        self.client.post(f"/api/v1/customers/{self.shop.id}/set-balance/", {
            "balance": "1582.00",
            "date": "2026-12-25",
        }, format="json")
        o_day1 = self.client.post("/api/v1/orders/", {
            "customer_id": str(self.shop.id),
            "order_date": "2026-12-25",
            "items": [{"product_id": str(self.product.id), "quantity": 10}],  # 350.00 -> total 1932
        }, format="json").data["id"]

        # Record GPay 500, then switch to Cash 500 on same day
        self.client.post("/api/v1/payments/sync-daily-payment/", {
            "customer_id": str(self.shop.id),
            "date": "2026-12-25",
            "cash_amount": "0.00",
            "gpay_amount": "500.00",
            "order_id": o_day1,
        }, format="json")
        swap_res = self.client.post("/api/v1/payments/sync-daily-payment/", {
            "customer_id": str(self.shop.id),
            "date": "2026-12-25",
            "cash_amount": "500.00",
            "gpay_amount": "0.00",
            "order_id": o_day1,
        }, format="json")
        self.assertEqual(swap_res.status_code, status.HTTP_200_OK)
        self.shop.refresh_from_db()
        # 1582 + 350 - 500 = 1432.00
        self.assertEqual(self.shop.current_balance, Decimal("1432.00"))

        # Day 2 (Dec 26): Create order 175.00, record GPay 2000.00 (creates -393.00 advance), then edit order AFTER payment
        o_day2 = self.client.post("/api/v1/orders/", {
            "customer_id": str(self.shop.id),
            "order_date": "2026-12-26",
            "items": [{"product_id": str(self.product.id), "quantity": 5}],  # 175.00
        }, format="json").data["id"]
        self.client.post("/api/v1/payments/sync-daily-payment/", {
            "customer_id": str(self.shop.id),
            "date": "2026-12-26",
            "cash_amount": "0.00",
            "gpay_amount": "2000.00",
            "order_id": o_day2,
        }, format="json")
        self.client.patch(f"/api/v1/orders/{o_day2}/", {
            "items": [{"product_id": str(self.product.id), "quantity": 6}],  # 210.00
        }, format="json")

        # Both balances-for-date AND Order list/detail MUST report identical Dec 26 Pre-Due (1432.00)
        bal26 = Decimal(self.client.get("/api/v1/customers/balances-for-date/?date=2026-12-26").data[str(self.shop.id)])
        order26_detail = Decimal(self.client.get(f"/api/v1/orders/{o_day2}/").data["previous_balance"])
        order26_list = Decimal(self.client.get("/api/v1/orders/?date=2026-12-26").data["results"][0]["previous_balance"])
        self.assertEqual(bal26, Decimal("1432.00"))
        self.assertEqual(order26_detail, Decimal("1432.00"))
        self.assertEqual(order26_list, Decimal("1432.00"))

        # Day 3 (Dec 27): Negative advance (1432 + 210 - 2000 = -358.00) carries over identically
        o_day3 = self.client.post("/api/v1/orders/", {
            "customer_id": str(self.shop.id),
            "order_date": "2026-12-27",
            "items": [{"product_id": str(self.product.id), "quantity": 10}],  # 350.00
        }, format="json").data["id"]
        bal27 = Decimal(self.client.get("/api/v1/customers/balances-for-date/?date=2026-12-27").data[str(self.shop.id)])
        order27_detail = Decimal(self.client.get(f"/api/v1/orders/{o_day3}/").data["previous_balance"])
        self.assertEqual(bal27, Decimal("-358.00"))
        self.assertEqual(order27_detail, Decimal("-358.00"))

        # Simulate corrupted DB balance from legacy v2.7 bug and verify reconcile_all_customer_balances() heals it
        Customer.objects.filter(pk=self.shop.pk).update(current_balance=Decimal("999.00"))
        fixed = reconcile_all_customer_balances()
        self.assertEqual(len(fixed), 1)
        self.shop.refresh_from_db()
        self.assertEqual(self.shop.current_balance, Decimal("-8.00"))

        # Customer summary MUST return matching outstanding_balance alongside current_balance
        summary_res = self.client.get(f"/api/v1/customers/{self.shop.id}/summary/").data
        self.assertEqual(Decimal(summary_res["current_balance"]), Decimal("-8.00"))
        self.assertEqual(Decimal(summary_res["outstanding_balance"]), Decimal("-8.00"))

        # Payment daily_summary MUST respect IST business date boundaries
        daily_sum = self.client.get("/api/v1/payments/daily_summary/?date=2026-12-26").data
        self.assertEqual(Decimal(daily_sum["upi_total"]), Decimal("2000.00"))

        # List endpoints with batch serializer context and skip_balances MUST succeed consistently
        pay_list = self.client.get("/api/v1/payments/?date=2026-12-26&status=COMPLETED&all=true").data
        pay_items = pay_list.get("results", pay_list) if isinstance(pay_list, dict) else pay_list
        self.assertGreaterEqual(len(pay_items), 1)
        ord_fast = self.client.get("/api/v1/orders/?date=2026-12-26&skip_balances=true&all=true").data
        ord_items = ord_fast.get("results", ord_fast) if isinstance(ord_fast, dict) else ord_fast
        self.assertEqual(len(ord_items), 1)
        self.assertEqual(ord_items[0]["previous_balance"], "0.00")
