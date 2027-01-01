from decimal import Decimal
from django.db import transaction
from rest_framework import viewsets, permissions, status, filters
from rest_framework.response import Response
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from apps.common.permissions import IsManagerOrOwner, IsAssignedDriverOrManagerOwner
from .models import Order
from .serializers import OrderSerializer, CreateOrderSerializer, UpdateOrderSerializer

class OrderViewSet(viewsets.ModelViewSet):
    """
    CRUD for sales orders.
    - Owner & Manager: Full access across all routes and drivers.
    - Driver: Isolated strictly to orders assigned to their user/route.
    """
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["order_number", "customer__name", "customer__phone"]
    ordering_fields = ["order_date", "total_amount", "created_at"]

    def get_serializer_class(self):
        if self.action == "create":
            return CreateOrderSerializer
        if self.action in ["update", "partial_update"]:
            return UpdateOrderSerializer
        return OrderSerializer

    def get_permissions(self):
        if self.action in ["create", "destroy", "update", "partial_update"]:
            return [IsManagerOrOwner()]
        return [permissions.IsAuthenticated(), IsAssignedDriverOrManagerOwner()]


    def get_queryset(self):
        user = self.request.user
        if not user.is_authenticated:
            return Order.objects.none()

        queryset = Order.objects.select_related("customer", "customer__route", "route", "driver", "driver__user", "delivery").prefetch_related("items__product", "credit_ledger_entries", "payments")

        # Query filters for managers/owners
        route_id = self.request.query_params.get("route")
        if route_id:
            queryset = queryset.filter(route_id=route_id)

        status_param = self.request.query_params.get("status")
        if status_param:
            queryset = queryset.filter(status=status_param)

        date_param = self.request.query_params.get("date")
        if date_param:
            queryset = queryset.filter(order_date=date_param)

        customer_id = self.request.query_params.get("customer")
        if customer_id:
            queryset = queryset.filter(customer_id=customer_id)

        if user.is_superuser or user.role in ["OWNER", "MANAGER"]:
            return queryset.order_by("-order_date", "-created_at")

        # Driver data isolation: driver ONLY sees their assigned orders
        if user.role == "DRIVER":
            return queryset.filter(driver__user=user).order_by("-order_date", "-created_at")

        return Order.objects.none()

    def list(self, request, *args, **kwargs):
        from apps.customers.serializers import build_customer_route_serializer_context
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        items = list(page) if page is not None else list(queryset)
        cust_ids = list({o.customer_id for o in items if o.customer_id})
        ctx = build_customer_route_serializer_context(
            self.get_serializer_context(),
            customer_ids=cust_ids,
            include_customer_extras=True,
        )
        skip_balances = str(request.query_params.get("skip_balances", "")).lower() in ("1", "true", "yes")
        if skip_balances:
            ctx["_skip_opening_balances"] = True
        else:
            ctx["_opening_balances_cache"] = self._build_opening_balances_cache(items)
        ctx["_unlinked_payments_cache"] = self._build_unlinked_payments_cache(items)
        serializer = self.get_serializer(items, many=True, context=ctx)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)

    def retrieve(self, request, *args, **kwargs):
        from apps.customers.serializers import build_customer_route_serializer_context
        instance = self.get_object()
        ctx = build_customer_route_serializer_context(
            self.get_serializer_context(),
            customer_ids=[instance.customer_id] if instance.customer_id else [],
            include_customer_extras=True,
        )
        ctx["_opening_balances_cache"] = self._build_opening_balances_cache([instance])
        ctx["_unlinked_payments_cache"] = self._build_unlinked_payments_cache([instance])
        serializer = self.get_serializer(instance, context=ctx)
        return Response(serializer.data)

    @staticmethod
    def _build_unlinked_payments_cache(orders):
        import zoneinfo
        from collections import defaultdict
        from apps.payments.models import Payment
        cust_ids = list({o.customer_id for o in orders if getattr(o, "customer_id", None)})
        if not cust_ids:
            return {}
        kolkata_tz = zoneinfo.ZoneInfo("Asia/Kolkata")
        cache = defaultdict(list)
        unlinked_qs = Payment.objects.filter(
            customer_id__in=cust_ids,
            order__isnull=True,
            status=Payment.Status.COMPLETED,
        )
        for p in unlinked_qs:
            if p.received_at:
                ist_d = p.received_at.astimezone(kolkata_tz).date()
                cache[(p.customer_id, ist_d)].append(p)
        return cache

    @staticmethod
    def _build_opening_balances_cache(orders):
        from collections import defaultdict
        from apps.customers.services import get_customers_opening_balances_for_date
        by_date = defaultdict(set)
        for o in orders:
            if getattr(o, "order_date", None) and getattr(o, "customer_id", None):
                by_date[o.order_date].add(o.customer_id)
        cache = {}
        for o_date, cids in by_date.items():
            bal_map = get_customers_opening_balances_for_date(o_date, list(cids))
            for cid_str, bal in bal_map.items():
                cache[f"{o_date}_{cid_str}"] = bal
        return cache

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        try:
            order = serializer.save()
            output_serializer = OrderSerializer(order)
            return Response(output_serializer.data, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial, context={"request": request})
        serializer.is_valid(raise_exception=True)
        try:
            order = serializer.save()
            output_serializer = OrderSerializer(order)
            return Response(output_serializer.data, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        user = request.user
        user_role = getattr(user, "role", "")
        is_authorized = user and (user.is_superuser or user_role in ["OWNER", "MANAGER"])
        if not is_authorized:
            raise PermissionDenied("You do not have permission to delete orders.")
        return super().destroy(request, *args, **kwargs)

    def perform_destroy(self, instance):
        with transaction.atomic():
            from django.db.models import F
            from apps.common.audit import log_activity
            from apps.credits.models import CreditTransaction
            from apps.customers.models import Customer

            order_number = instance.order_number
            order_id = instance.id
            actor = self.request.user if (self.request and self.request.user and self.request.user.is_authenticated) else None

            sale_tx = CreditTransaction.objects.filter(
                reference_order=instance,
                transaction_type=CreditTransaction.TransactionType.CREDIT_SALE,
            ).first()
            if sale_tx:
                refund_amt = Decimal(str(sale_tx.amount)).quantize(Decimal("0.01"))
                customer = Customer.objects.select_for_update().get(id=instance.customer_id)
                new_bal = (customer.current_balance - refund_amt).quantize(Decimal("0.01"))
                customer.current_balance = new_bal
                customer.save(update_fields=["current_balance", "updated_at"])

                # Keep subsequent credit ledger balance_after snapshots consistent after removing this sale
                if refund_amt != Decimal("0.00"):
                    CreditTransaction.objects.filter(
                        customer=customer,
                        created_at__gt=sale_tx.created_at,
                        balance_after__isnull=False,
                    ).update(balance_after=F("balance_after") - refund_amt)

                sale_tx.delete()
                log_activity(
                    user=actor,
                    action="DELETED",
                    entity_type="ORDER",
                    entity_id=order_id,
                    entity_name=f"Order #{order_number}",
                    summary=f"Deleted order #{order_number} (₹{refund_amt}) for {customer.name}. New Bal: ₹{new_bal}",
                    details={
                        "order_number": order_number,
                        "customer": customer.name,
                        "refunded_amount": str(refund_amt),
                        "new_balance": str(new_bal),
                    },
                )
            instance.delete()
        
    @action(detail=True, methods=["post"], permission_classes=[IsManagerOrOwner])
    def reopen(self, request, pk=None):
        instance = self.get_object()
        reason = request.data.get("reason")
        if not reason:
            return Response({"error": "A reason is required to reopen an order."}, status=status.HTTP_400_BAD_REQUEST)
            
        from .services import reopen_order_service
        try:
            order = reopen_order_service(instance.id, request.user, reason)
            return Response(OrderSerializer(order).data, status=status.HTTP_200_OK)
        except ValueError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
            
    @action(detail=True, methods=["get"], permission_classes=[IsManagerOrOwner])
    def activity(self, request, pk=None):
        instance = self.get_object()
        logs = instance.activity_logs.all()
        data = []
        for log in logs:
            data.append({
                "id": str(log.id),
                "timestamp": log.created_at,
                "action": log.action,
                "user_name": log.user_name,
                "user_role": log.user_role,
                "source": log.source,
                "details": log.details,
            })
        return Response(data)

