"""Best-effort durable customer preference memory."""

from collections import Counter
from datetime import datetime, timezone
from typing import Any

from src.services.supabase.client import create_supabase_client


def load_customer_memory(user_id: str) -> dict[str, Any]:
    client = create_supabase_client()
    rows = client.table("customer_preferences").select("preferences").eq("user_id", user_id).limit(1).execute().data or []
    profile = dict(rows[0].get("preferences") or {}) if rows else {}
    conversations = client.table("conversations").select("summary,allergies").eq("user_id", user_id).order("updated_at", desc=True).limit(3).execute().data or []
    if conversations:
        profile["recent_summaries"] = [str(row.get("summary", ""))[:500] for row in conversations if row.get("summary")]
        if "allergies" not in profile:
            latest_allergies = [str(value).casefold() for value in (conversations[0].get("allergies") or []) if isinstance(value, str)]
            if latest_allergies:
                profile["allergies"] = latest_allergies
                profile["allergies_confirmed"] = True
    orders = client.table("orders").select("id").eq("user_id", user_id).in_("status", ["sent", "confirmed", "preparing", "ready", "completed"]).order("submitted_at", desc=True).limit(20).execute().data or []
    order_ids = [str(row["id"]) for row in orders if row.get("id")]
    item_rows = client.table("order_items").select("name,quantity").in_("order_id", order_ids).execute().data or [] if order_ids else []
    counts = Counter()
    for row in item_rows:
        name, qty = row.get("name"), row.get("quantity", 1)
        if isinstance(name, str) and isinstance(qty, int) and qty > 0:
            counts[name] += qty
    profile["frequent_orders"] = [name for name, _ in counts.most_common(5)]
    return profile


def save_customer_memory(user_id: str, profile: dict[str, Any]) -> None:
    """Upsert a validated profile snapshot; caller handles transient failures."""
    keys = ("favorite_foods", "disliked_ingredients", "dietary_preferences", "budget", "allergies", "allergies_confirmed")
    preferences = {key: profile.get(key, [] if key != "budget" else None) for key in keys}
    create_supabase_client().table("customer_preferences").upsert(
        {"user_id": user_id, "preferences": preferences, "updated_at": datetime.now(timezone.utc).isoformat()}, on_conflict="user_id"
    ).execute()
