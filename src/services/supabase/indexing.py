"""Menu indexing in Supabase."""

import logging
from collections.abc import Sequence
from typing import Any

from src.dtos.food import FoodDTO
from src.services.supabase.client import create_supabase_client
from src.services.supabase.embeddings import embed_documents

logger = logging.getLogger(__name__)
_DELETE_BATCH_SIZE = 500


def sync_foods_to_supabase(foods: Sequence[FoodDTO]) -> int:
    """Synchronize the Supabase menu with the latest scraped foods.

    The scrape is treated as a complete snapshot: current records are upserted
    by ID and records no longer present in the snapshot are deleted. An empty
    snapshot is ignored so a failed or malformed scrape cannot erase the menu.
    """
    if not foods:
        return 0

    client = create_supabase_client()
    existing_rows = client.table("menu_items").select("id").execute().data or []
    existing_ids = {
        str(row["id"])
        for row in existing_rows
        if isinstance(row, dict) and row.get("id") is not None
    }
    scraped_ids = {food.id for food in foods}

    embeddings = embed_documents(foods)
    rows: list[dict[str, Any]] = []
    for food, embedding in zip(foods, embeddings):
        data = food.to_dict()
        data["embedding"] = embedding
        rows.append(data)

    client.table("menu_items").upsert(rows, on_conflict="id").execute()

    stale_ids = sorted(existing_ids - scraped_ids)
    for start in range(0, len(stale_ids), _DELETE_BATCH_SIZE):
        batch = stale_ids[start : start + _DELETE_BATCH_SIZE]
        client.table("menu_items").delete().in_("id", batch).execute()

    logger.info(
        "Synchronized %d menu items and removed %d stale items",
        len(rows),
        len(stale_ids),
    )
    return len(rows)
