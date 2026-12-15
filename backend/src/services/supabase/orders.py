"""Persistence for submitted customer orders."""

from collections.abc import Sequence
from typing import TypedDict

from src.services.supabase.client import create_supabase_client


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
