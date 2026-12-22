"""Persistence for submitted customer orders."""

from collections.abc import Sequence
from datetime import datetime, timedelta, timezone
import logging
from src.dtos.order_state import OrderItem as OrderItemData

from src.services.supabase.client import create_supabase_client

logger = logging.getLogger(__name__)
def get_admin_analytics(period: str = "7d") -> dict[str, object]:
    """Return live dashboard aggregates from the persisted order and menu data."""
    periods = {"24h": timedelta(hours=24), "7d": timedelta(days=7), "2w": timedelta(days=14), "month": timedelta(days=30), "year": timedelta(days=365)}
    if period not in periods:
        raise ValueError("Unsupported analytics period.")

    now = datetime.now(timezone.utc)
    start = now - periods[period]
    client = create_supabase_client()
    orders = client.table("orders").select("id,user_id,status,submitted_at,estimated_minutes,auto_ready_at,table_number").gte("submitted_at", start.isoformat()).order("submitted_at").execute().data or []
    order_ids = [str(order["id"]) for order in orders]
    items = client.table("order_items").select("order_id,name,quantity").in_("order_id", order_ids).execute().data or [] if order_ids else []
    menu_rows = client.table("menu_items").select("name,price").execute().data or []
    prices = {str(row.get("name", "")).casefold(): float(row.get("price") or 0) for row in menu_rows}
    items_by_order: dict[str, list[dict[str, object]]] = {order_id: [] for order_id in order_ids}
    for item in items:
        items_by_order.setdefault(str(item["order_id"]), []).append(item)

    def order_total(order_id: str) -> float:
        return sum(float(item.get("quantity") or 0) * prices.get(str(item.get("name", "")).casefold(), 0) for item in items_by_order.get(order_id, []))

    def bucket_key(value: datetime) -> str:
        if period == "24h":
            return value.astimezone(timezone.utc).strftime("%H:00")
        if period == "year":
            return value.astimezone(timezone.utc).strftime("%b")
        return value.astimezone(timezone.utc).strftime("%d %b")

    bucket_count = 24 if period == "24h" else 12 if period == "year" else int(period[:-1]) if period in {"7d", "2w"} else 30
    step = periods[period] / bucket_count
    labels = [bucket_key(start + step * index) for index in range(bucket_count)]
    revenue_by_bucket = {label: 0.0 for label in labels}
    status_counts = {"sent": 0, "confirmed": 0, "preparing": 0, "ready": 0, "completed": 0, "cancelled": 0}
    revenue = 0.0
    for order in orders:
        status = str(order.get("status", "sent"))
        status_counts[status] = status_counts.get(status, 0) + 1
        total = order_total(str(order["id"]))
        if status != "cancelled":
            revenue += total
            submitted_at = datetime.fromisoformat(str(order["submitted_at"]).replace("Z", "+00:00"))
            index = min(bucket_count - 1, max(0, int((submitted_at - start).total_seconds() / step.total_seconds())))
            revenue_by_bucket[labels[index]] += total
    series = [{"label": label, "value": round(revenue_by_bucket[label], 2)} for label in labels]
    return {"period": period, "total_orders": len(orders), "revenue": round(revenue, 2), "status_counts": status_counts, "series": series}


def save_order(user_id: str, items: Sequence[OrderItemData], session_id: str = '') -> str:
    """Persist a submitted order and return its database ID.

    The database function inserts the order header and all item snapshots in a
    single transaction. Item names are intentionally stored as snapshots so an
    order remains accurate if the menu changes later.
    """
    normalized_user_id = user_id.strip()
    if not normalized_user_id:
        raise ValueError("user_id is required to save an order.")
    if not items:
        raise ValueError("An order must contain at least one item.")

    table = session_id.removeprefix("table-")
    has_table = session_id.startswith("table-") and table.isdecimal()
    response = create_supabase_client().rpc(
        "create_table_order" if has_table else "create_order",
        {
            "p_user_id": normalized_user_id,
            **({"p_table": int(table)} if has_table else {}),
            "p_items": [dict(item) for item in items],
        },
    ).execute()
    rows = response.data or []
    if not rows or not rows[0].get("id"):
        raise RuntimeError("The database did not return the new order ID.")
    return str(rows[0]["id"])


def list_orders(user_id: str) -> list[dict[str, object]]:
    normalized_user_id = user_id.strip()
    if not normalized_user_id:
        raise ValueError("user_id is required to list orders.")
    client = create_supabase_client()
    orders = list(
        client.table("orders")
        .select("id,user_id,status,submitted_at,estimated_minutes,auto_ready_at,table_number")
        .eq("user_id", normalized_user_id)
        .order("submitted_at", desc=True)
        .execute()
        .data
        or []
    )
    order_ids = [str(order["id"]) for order in orders]
    if not order_ids:
        return orders
    items = client.table("order_items").select(
        "id,order_id,name,quantity,customizations"
    ).in_("order_id", order_ids).execute().data or []
    items_by_order: dict[str, list[dict[str, object]]] = {order_id: [] for order_id in order_ids}
    for item in items:
        items_by_order.setdefault(str(item["order_id"]), []).append(dict(item))
    for order in orders:
        order["order_items"] = items_by_order.get(str(order["id"]), [])
    return orders


def list_all_orders(start: datetime | None = None, end: datetime | None = None) -> list[dict[str, object]]:
    client = create_supabase_client()
    orders = []
    # Fetch the related items with each page to avoid a long list of IDs in the URL.
    while True:
        query = client.table("orders").select(
            "id,user_id,status,submitted_at,estimated_minutes,auto_ready_at,table_number,"
            "order_items(id,order_id,name,quantity,customizations)"
        )
        if start and end:
            query = query.gte("submitted_at", start.isoformat()).lt("submitted_at", end.isoformat())
        page = (query.order("submitted_at", desc=True).order("id")
                .range(len(orders), len(orders) + 499).execute()).data or []
        orders.extend(page)
        if len(page) < 500:
            return orders


def advance_timed_orders() -> list[dict[str, object]]:
    """Return only orders atomically advanced by this poll."""
    return create_supabase_client().rpc("advance_timed_orders", {}).execute().data or []


def update_order_status(order_id: str, new_status: str, estimated_minutes: int | None = None) -> dict[str, object]:
    """Update an order's workflow status and return the complete order."""
    allowed_statuses = {"sent", "confirmed", "preparing", "ready", "completed", "cancelled"}
    if new_status not in allowed_statuses:
        raise ValueError("Unsupported order status.")
    client = create_supabase_client()
    deadline = None
    if estimated_minutes is not None:
        if new_status not in {"confirmed", "preparing"} or not 1 <= estimated_minutes <= 240:
            raise ValueError("Set a 1–240 minute timer on an accepted or preparing order.")
        deadline = (datetime.now(timezone.utc) + timedelta(minutes=estimated_minutes)).isoformat()
    # Any manual change, including stopping a timer at the same stage, disarms it.
    changes = {"status": new_status, "estimated_minutes": estimated_minutes, "auto_ready_at": deadline}
    allowed_from = {
        "confirmed": ["sent", "confirmed"],
        "preparing": ["confirmed", "preparing"],
        "ready": ["preparing", "ready"],
        "completed": ["ready"],
        "cancelled": ["sent", "confirmed", "preparing", "ready"],
    }
    if new_status not in allowed_from:
        raise ValueError("Cannot revert an order to sent.")
    updated = (client.table("orders").update(changes).eq("id", order_id)
               .in_("status", allowed_from[new_status]).execute()).data or []
    if not updated:
        raise LookupError("Order not found.")
    order = (
        client.table("orders")
        .select("id,user_id,status,submitted_at,estimated_minutes,auto_ready_at,table_number,order_items(id,name,quantity,customizations)")
        .eq("id", order_id)
        .maybe_single()
        .execute()
    ).data
    if not order:
        raise LookupError("Order not found.")
    return order


def admin_update_order_items(order_id: str, items: Sequence[OrderItemData]) -> dict[str, object]:
    """Update order item snapshots from the trusted admin application."""
    if not items:
        raise ValueError("An order must contain at least one item.")
    client = create_supabase_client()
    current = (
        client.table("orders")
        .select("id,status")
        .eq("id", order_id)
        .maybe_single()
        .execute()
    ).data
    if not current:
        raise LookupError("Order not found.")
    if current["status"] in {"completed", "cancelled"}:
        raise PermissionError("This order can no longer be changed.")
    client.table("order_items").delete().eq("order_id", order_id).execute()
    client.table("order_items").insert(
        [{"order_id": order_id, **dict(item)} for item in items]
    ).execute()
    rows = client.table("orders").select(
        "id,user_id,status,submitted_at,estimated_minutes,auto_ready_at,table_number,order_items(id,name,quantity,customizations)"
    ).eq("id", order_id).execute().data or []
    if not rows:
        raise LookupError("Order not found.")
    return rows[0]


def update_order(order_id: str, user_id: str, items: Sequence[OrderItemData], table: int) -> dict[str, object]:
    if not items:
        raise ValueError("An order must contain at least one item.")
    client = create_supabase_client()
    current = (
        client.table("orders")
        .select("id,status")
        .eq("id", order_id)
        .eq("user_id", user_id.strip())
        .eq("table_number", table)
        .maybe_single()
        .execute()
    ).data
    if not current:
        raise LookupError("Order not found.")
    if current["status"] in {"confirmed", "preparing", "ready", "completed", "cancelled"}:
        raise PermissionError("This order can no longer be changed.")
    client.table("order_items").delete().eq("order_id", order_id).execute()
    client.table("order_items").insert(
        [{"order_id": order_id, **dict(item)} for item in items]
    ).execute()
    rows = client.table("orders").select(
        "id,user_id,status,submitted_at,estimated_minutes,auto_ready_at,table_number,order_items(id,name,quantity,customizations)"
    ).eq("id", order_id).eq("user_id", user_id.strip()).execute().data or []
    return rows[0]


def delete_order(order_id: str, user_id: str, table: int) -> None:
    client = create_supabase_client()
    current = (
        client.table("orders")
        .select("id,status")
        .eq("id", order_id)
        .eq("user_id", user_id.strip())
        .eq("table_number", table)
        .maybe_single()
        .execute()
    ).data
    if not current:
        raise LookupError("Order not found.")
    if current["status"] in {"confirmed", "preparing", "ready", "completed", "cancelled"}:
        raise PermissionError("This order can no longer be deleted.")
    cancelled = (client.table("orders").update({"status": "cancelled"})
                 .eq("id", order_id).eq("user_id", user_id.strip())
                 .eq("status", "sent").execute()).data
    if not cancelled:
        raise PermissionError("This order can no longer be cancelled.")
