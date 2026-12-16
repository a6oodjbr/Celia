"""Persistence for submitted customer orders."""

from collections.abc import Sequence
import logging
from typing import TypedDict

from src.services.supabase.client import create_supabase_client

logger = logging.getLogger(__name__)


class OrderItemData(TypedDict):
    name: str
    quantity: int
    customizations: list[str]


def save_order(user_id: str, items: Sequence[OrderItemData]) -> str:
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

    response = create_supabase_client().rpc(
        "create_order",
        {
            "p_user_id": normalized_user_id,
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
        .select("id,user_id,status,submitted_at")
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


def list_all_orders() -> list[dict[str, object]]:
    client = create_supabase_client()
    orders = list(client.table("orders").select("id,user_id,status,submitted_at").order("submitted_at", desc=True).execute().data or [])
    order_ids = [str(order["id"]) for order in orders]
    items = client.table("order_items").select("id,order_id,name,quantity,customizations").in_("order_id", order_ids).execute().data or [] if order_ids else []
    items_by_order: dict[str, list[dict[str, object]]] = {order_id: [] for order_id in order_ids}
    for item in items:
        items_by_order.setdefault(str(item["order_id"]), []).append(dict(item))
    for order in orders:
        order["order_items"] = items_by_order.get(str(order["id"]), [])
    return orders


def update_order_status(order_id: str, new_status: str) -> dict[str, object]:
    """Update an order's workflow status and return the complete order."""
    allowed_statuses = {"submitted", "preparing", "ready", "completed", "cancelled"}
    if new_status not in allowed_statuses:
        raise ValueError("Unsupported order status.")
    client = create_supabase_client()
    updated = (
        client.table("orders")
        .update({"status": new_status})
        .eq("id", order_id)
        .execute()
    ).data or []
    if not updated:
        raise LookupError("Order not found.")
    order = (
        client.table("orders")
        .select("id,user_id,status,submitted_at,order_items(id,name,quantity,customizations)")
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
        "id,user_id,status,submitted_at,order_items(id,name,quantity,customizations)"
    ).eq("id", order_id).execute().data or []
    if not rows:
        raise LookupError("Order not found.")
    return rows[0]


def update_order(order_id: str, user_id: str, items: Sequence[OrderItemData]) -> dict[str, object]:
    if not items:
        raise ValueError("An order must contain at least one item.")
    client = create_supabase_client()
    current = (
        client.table("orders")
        .select("id,status")
        .eq("id", order_id)
        .eq("user_id", user_id.strip())
        .maybe_single()
        .execute()
    ).data
    if not current:
        raise LookupError("Order not found.")
    if current["status"] in {"preparing", "ready", "completed", "cancelled"}:
        raise PermissionError("This order can no longer be changed.")
    client.table("order_items").delete().eq("order_id", order_id).execute()
    client.table("order_items").insert(
        [{"order_id": order_id, **dict(item)} for item in items]
    ).execute()
    rows = client.table("orders").select(
        "id,user_id,status,submitted_at,order_items(id,name,quantity,customizations)"
    ).eq("id", order_id).eq("user_id", user_id.strip()).execute().data or []
    return rows[0]


def delete_order(order_id: str, user_id: str) -> None:
    client = create_supabase_client()
    current = (
        client.table("orders")
        .select("id,status")
        .eq("id", order_id)
        .eq("user_id", user_id.strip())
        .maybe_single()
        .execute()
    ).data
    if not current:
        raise LookupError("Order not found.")
    if current["status"] in {"preparing", "ready", "completed", "cancelled"}:
        raise PermissionError("This order can no longer be deleted.")
    client.table("orders").update({"status": "cancelled"}).eq("id", order_id).eq("user_id", user_id.strip()).execute()
