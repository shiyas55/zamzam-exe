from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from apps.products.models import Product
from .models import Customer, CustomerProductPrice

def get_effective_product_price(customer, product):
    """
    Determines effective selling price for a customer and product:
    1. Checks active CustomerProductPrice for this (customer, product) valid today.
    2. Falls back to product.unit_price if no custom price exists.
    Returns: (price: Decimal, is_custom: bool, price_record_id: Optional[str])
    """
    today = timezone.localdate()
    from django.db.models import Q
    custom_price_obj = CustomerProductPrice.objects.filter(
        customer=customer,
        product=product,
        is_active=True,
        effective_from__lte=today,
    ).filter(
        Q(effective_to__isnull=True) | Q(effective_to__gte=today)
    ).order_by("-effective_from", "-created_at").first()

    if custom_price_obj and custom_price_obj.price > Decimal("0.00"):
        return custom_price_obj.price, True, str(custom_price_obj.id)
    return product.unit_price, False, None


def set_customer_product_price(customer=None, product=None, price=None, effective_from=None, effective_to=None, user=None, customer_id=None, product_id=None):
    """
    Configures or updates customer-specific wholesale price for a product.
    Deactivates any previous active price for this customer+product.
    If price is 0, deactivates custom pricing so it falls back to standard product price.
    """
    if customer is None and customer_id is not None:
        customer = customer_id
    if product is None and product_id is not None:
        product = product_id

    price = Decimal(str(price)).quantize(Decimal("0.01"))
    if price < Decimal("0.00"):
        raise ValueError("Price cannot be negative.")

    if effective_from is None:
        effective_from = timezone.localdate()

    with transaction.atomic():
        cust_obj = customer if isinstance(customer, Customer) else Customer.objects.get(id=customer)
        prod_obj = product if isinstance(product, Product) else Product.objects.get(id=product)

        # Find previous active price for audit log comparison
        prev_price_obj = CustomerProductPrice.objects.filter(
            customer=cust_obj,
            product=prod_obj,
            is_active=True
        ).first()
        old_price_val = str(prev_price_obj.price) if prev_price_obj else str(prod_obj.unit_price)

        # Deactivate existing active prices for this customer & product
        CustomerProductPrice.objects.filter(
            customer=cust_obj,
            product=prod_obj,
            is_active=True
        ).update(is_active=False, updated_by=user)

        if price == Decimal("0.00"):
            # Setting price to 0 clears/resets custom rate back to standard base price
            return None

        # Create new active price
        new_price = CustomerProductPrice.objects.create(
            customer=cust_obj,
            product=prod_obj,
            price=price,
            effective_from=effective_from,
            effective_to=effective_to,
            is_active=True,
            created_by=user,
            updated_by=user,
        )

        from apps.common.audit import log_activity
        log_activity(
            user=user,
            action="UPDATED" if prev_price_obj else "CREATED",
            entity_type="PRICE",
            entity_id=new_price.id,
            entity_name=f"{cust_obj.name} - {prod_obj.name}",
            summary=f"Changed {cust_obj.name}'s {prod_obj.name} price: ₹{old_price_val} → ₹{new_price.price}",
            details={
                "customer": cust_obj.name,
                "product": prod_obj.name,
                "old_price": old_price_val,
                "new_price": str(new_price.price),
            },
        )

    return new_price


def get_customers_opening_balances_for_date(target_date, customer_ids=None):
    """
    Computes opening receivable due for customers at the START of target_date
    (i.e. the balance owed BEFORE that day's orders, payments, and adjustments).

    Forward Chronological Carryover Principle:
        - If an explicit "set to ₹X" opening adjustment exists on or before target_date,
          the latest such anchor date D_adj <= target_date defines the exact opening
          balance at the start of D_adj, and orders/payments/adjustments from D_adj
          up to (but excluding) target_date carry forward cleanly (preserving advance/negative credits).
        - Otherwise, starts from initial balance at first order (or OPENING_BALANCE entries)
          and rolls forward all orders, completed payments, and adjustments strictly before target_date.

    Returns: dict { str(customer_id): str(opening_balance_decimal_formatted) }
    """
    import datetime
    import re
    import zoneinfo
    from decimal import Decimal
    from django.db.models import Sum
    from apps.orders.models import Order
    from apps.payments.models import Payment
    from apps.credits.models import CreditTransaction

    if isinstance(target_date, str):
        target_date = datetime.date.fromisoformat(str(target_date).strip()[:10])

    kolkata_tz = zoneinfo.ZoneInfo("Asia/Kolkata")
    target_start = timezone.make_aware(datetime.datetime.combine(target_date, datetime.time.min), kolkata_tz)
    target_end = timezone.make_aware(datetime.datetime.combine(target_date, datetime.time.max), kolkata_tz)

    customers_qs = Customer.objects.filter(is_active=True)
    if customer_ids:
        customers_qs = customers_qs.filter(id__in=customer_ids)

    customers = list(customers_qs.values("id", "name"))
    cust_ids = [c["id"] for c in customers]
    if not cust_ids:
        return {}

    # 1. Inspect explicit "set to ₹X" opening adjustments on or before target_date (in Asia/Kolkata)
    target_adjs = {}
    latest_anchor_adjs = {}  # cid -> (anchor_date, anchor_amount, adj_created_at)
    all_set_adjs_qs = CreditTransaction.objects.filter(
        customer_id__in=cust_ids,
        transaction_type=CreditTransaction.TransactionType.ADJUSTMENT,
        reference_order__isnull=True,
        created_at__lte=target_end,
    ).order_by("created_at", "id")
    for adj in all_set_adjs_qs:
        adj_ist_date = adj.created_at.astimezone(kolkata_tz).date()
        notes = adj.notes or ""
        m = re.search(r"set to ₹?(-?[\d\.]+)", notes)
        if adj_ist_date == target_date:
            if adj.customer_id not in target_adjs or "set to" in notes.lower():
                target_adjs[adj.customer_id] = adj
        if m:
            anchor_val = Decimal(m.group(1)).quantize(Decimal("0.01"))
            prev_anchor = latest_anchor_adjs.get(adj.customer_id)
            # Keep the chronologically latest anchor date (tie-breaking by later created_at/id)
            if prev_anchor is None or adj_ist_date >= prev_anchor[0]:
                latest_anchor_adjs[adj.customer_id] = (adj_ist_date, anchor_val, adj.created_at)

    # 2. Find earliest order for each customer to determine initial starting balance (when no anchor exists)
    earliest_orders = {}
    for o in (
        Order.objects.filter(customer_id__in=cust_ids)
        .exclude(status=Order.Status.CANCELLED)
        .order_by("order_date", "created_at")
        .prefetch_related("credit_ledger_entries")
    ):
        if o.customer_id not in earliest_orders:
            earliest_orders[o.customer_id] = o

    initial_balances = {}
    first_order_dates = {}
    earliest_sale_created_at = {}
    for cid in cust_ids:
        eo = earliest_orders.get(cid)
        if eo:
            first_order_dates[cid] = eo.order_date
            cs = next(
                (tx for tx in eo.credit_ledger_entries.all() if tx.transaction_type == "CREDIT_SALE"),
                None,
            )
            if cs:
                earliest_sale_created_at[cid] = cs.created_at
                if cs.balance_before is not None:
                    initial_balances[cid] = cs.balance_before
                elif cs.balance_after is not None:
                    initial_balances[cid] = cs.balance_after - cs.amount

    # 3. Orders prior to target_date (grouped cleanly by customer & order_date for anchor support)
    orders_rows = (
        Order.objects.filter(customer_id__in=cust_ids, order_date__lt=target_date)
        .exclude(status=Order.Status.CANCELLED)
        .values("customer_id", "order_date")
        .annotate(total=Sum("total_amount"))
    )
    orders_by_cust_date = {}
    orders_by_cust = {}
    for row in orders_rows:
        cid = row["customer_id"]
        amt = row["total"] or Decimal("0.00")
        orders_by_cust[cid] = orders_by_cust.get(cid, Decimal("0.00")) + amt
        orders_by_cust_date.setdefault(cid, []).append((row["order_date"], amt))

    # 4. Completed payments prior to target_start (explicit Asia/Kolkata boundary)
    payments_rows = (
        Payment.objects.filter(
            customer_id__in=cust_ids,
            status=Payment.Status.COMPLETED,
            received_at__lt=target_start,
        )
        .values("customer_id", "received_at", "amount")
    )
    payments_by_cust_date = {}
    payments_by_cust = {}
    for row in payments_rows:
        cid = row["customer_id"]
        amt = row["amount"] or Decimal("0.00")
        p_date = row["received_at"].astimezone(kolkata_tz).date()
        payments_by_cust[cid] = payments_by_cust.get(cid, Decimal("0.00")) + amt
        payments_by_cust_date.setdefault(cid, []).append((p_date, amt))

    # 4b. Inspect orphaned CREDIT_SALE rows (from legacy deleted orders whose reference_order became NULL)
    orphaned_sales_by_cust = {}
    for row in CreditTransaction.objects.filter(
        customer_id__in=cust_ids,
        transaction_type=CreditTransaction.TransactionType.CREDIT_SALE,
        reference_order__isnull=True,
    ).values("customer_id", "created_at", "notes"):
        m = re.search(r"#([A-Za-z0-9-]+)", row.get("notes") or "")
        if m:
            orphaned_sales_by_cust.setdefault(row["customer_id"], {})[m.group(1)] = row["created_at"]

    # 5. Standalone adjustments prior to target_start
    adjs_qs = CreditTransaction.objects.filter(
        customer_id__in=cust_ids,
        transaction_type=CreditTransaction.TransactionType.ADJUSTMENT,
        reference_order__isnull=True,
        created_at__lt=target_start,
    ).values("customer_id", "created_at", "amount", "notes")
    adjs_by_cust = {}
    adjs_before_target_all = {}
    non_set_adjs_list = {}
    for row in adjs_qs:
        cid = row["customer_id"]
        notes = row.get("notes") or ""
        del_match = re.search(r"Order\s+#([A-Za-z0-9-]+)\s+was deleted", notes, re.IGNORECASE)
        if del_match:
            eo_sale_ts = earliest_sale_created_at.get(cid)
            deleted_order_ts = orphaned_sales_by_cust.get(cid, {}).get(del_match.group(1))
            if not (eo_sale_ts and deleted_order_ts and deleted_order_ts < eo_sale_ts):
                continue

        adjs_before_target_all[cid] = adjs_before_target_all.get(cid, Decimal("0.00")) + row["amount"]
        adj_date = row["created_at"].astimezone(kolkata_tz).date()
        if not re.search(r"set to ₹?(-?[\d\.]+)", notes):
            non_set_adjs_list.setdefault(cid, []).append((adj_date, row["amount"]))

        f_date = first_order_dates.get(cid)
        eo_sale_ts = earliest_sale_created_at.get(cid)
        if f_date is None or adj_date > f_date or (eo_sale_ts and row["created_at"] > eo_sale_ts):
            adjs_by_cust[cid] = adjs_by_cust.get(cid, Decimal("0.00")) + row["amount"]

    # 6. Opening balance entries created at customer registration
    opening_entries_by_cust = {}
    for row in CreditTransaction.objects.filter(
        customer_id__in=cust_ids,
        transaction_type=CreditTransaction.TransactionType.OPENING_BALANCE,
    ).values("customer_id", "created_at", "amount"):
        if row["created_at"].astimezone(kolkata_tz).date() <= target_date:
            cid = row["customer_id"]
            opening_entries_by_cust[cid] = opening_entries_by_cust.get(cid, Decimal("0.00")) + row["amount"]

    results = {}
    for c in customers:
        cid = c["id"]
        cid_str = str(cid)

        # Explicit adjustment on target_date takes highest priority
        if cid in target_adjs:
            adj = target_adjs[cid]
            m = re.search(r"set to ₹?(-?[\d\.]+)", adj.notes or "")
            if m:
                results[cid_str] = str(Decimal(m.group(1)).quantize(Decimal("0.01")))
                continue
            elif adj.balance_after is not None:
                results[cid_str] = str(Decimal(adj.balance_after).quantize(Decimal("0.01")))
                continue

        # If an earlier "set to ₹X" opening anchor exists, replay cleanly from that anchor date forward
        anchor = latest_anchor_adjs.get(cid)
        if anchor is not None and anchor[0] < target_date:
            anchor_date, anchor_val, _ = anchor
            o_sum = sum((amt for d, amt in orders_by_cust_date.get(cid, []) if d >= anchor_date), Decimal("0.00"))
            p_sum = sum((amt for d, amt in payments_by_cust_date.get(cid, []) if d >= anchor_date), Decimal("0.00"))
            a_sum = sum((amt for d, amt in non_set_adjs_list.get(cid, []) if d >= anchor_date), Decimal("0.00"))
            opening = anchor_val + o_sum - p_sum + a_sum
            results[cid_str] = str(opening.quantize(Decimal("0.01")))
            continue

        f_date = first_order_dates.get(cid)
        # If target_date is exactly the first order day (and no anchor existed), use initial recorded balance
        if f_date and f_date == target_date:
            init_bal = initial_balances.get(cid, Decimal("0.00"))
            results[cid_str] = str(init_bal.quantize(Decimal("0.01")))
            continue

        # If target_date is strictly before the first order ever existed, use pre-order ledger activity before target_date
        if f_date and f_date > target_date:
            pre_opening = (
                opening_entries_by_cust.get(cid, Decimal("0.00"))
                - payments_by_cust.get(cid, Decimal("0.00"))
                + adjs_before_target_all.get(cid, Decimal("0.00"))
            )
            results[cid_str] = str(pre_opening.quantize(Decimal("0.01")))
            continue

        init_bal = opening_entries_by_cust.get(cid, Decimal("0.00")) if f_date is None else initial_balances.get(cid, Decimal("0.00"))
        orders_sum = orders_by_cust.get(cid, Decimal("0.00"))
        payments_sum = payments_by_cust.get(cid, Decimal("0.00"))
        adjs_sum = adjs_by_cust.get(cid, Decimal("0.00"))

        opening = init_bal + orders_sum - payments_sum + adjs_sum
        results[cid_str] = str(opening.quantize(Decimal("0.01")))

    return results

