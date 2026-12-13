"""Menu indexing in Supabase."""

import json
import logging
from collections.abc import Sequence
from typing import Any

from src.dtos.food import FoodDTO
from src.config.settings import settings
from src.services.supabase.client import create_supabase_client
from src.services.supabase.embeddings import embed_documents

logger = logging.getLogger(__name__)
_FOOD_COLUMNS = (
    "id,name,slug,category,description,price,calories,"
    "calories_estimation_method,price_estimation_method,"
    "image,ingredients,tags,popular,customizations"
)


def _same_food(food: FoodDTO, row: dict[str, Any]) -> bool:
    current = food.to_dict()
    stored = {key: row.get(key) for key in current}
    current["price"] = float(current["price"])
    try:
        stored["price"] = float(stored["price"])
    except (TypeError, ValueError):
        return False
    return json.dumps(current, sort_keys=True, default=str) == json.dumps(
        stored, sort_keys=True, default=str
    )


def sync_foods_to_supabase(foods: Sequence[FoodDTO]) -> int:
    """Synchronize the Supabase menu with the latest scraped foods.

    New and changed records are embedded and upserted. Records no longer
    present in the scrape are deleted.
    """
    if not foods:
        return 0

    client = create_supabase_client()
    existing_rows = (
        client.table("menu_items").select(_FOOD_COLUMNS).execute().data or []
    )
    existing_ids = {
        str(row["id"])
        for row in existing_rows
        if isinstance(row, dict) and row.get("id") is not None
    }
    scraped_ids = {food.id for food in foods}

    existing_by_id = {
        str(row["id"]): row
        for row in existing_rows
        if isinstance(row, dict) and row.get("id") is not None
    }
    changed = [
        food
        for food in foods
        if food.id not in existing_by_id
        or not _same_food(food, existing_by_id[food.id])
    ]

    embeddings = embed_documents(changed)
    rows: list[dict[str, Any]] = []
    for food, embedding in zip(changed, embeddings):
        data = food.to_dict()
        data["embedding"] = embedding
        rows.append(data)

    if rows:
        client.table("menu_items").upsert(rows, on_conflict="id").execute()

    stale_ids = sorted(existing_ids - scraped_ids)
    for start in range(0, len(stale_ids), settings.delete_batch_size):
        batch = stale_ids[start : start + settings.delete_batch_size]
        client.table("menu_items").delete().in_("id", batch).execute()

    logger.info(
        "Synchronized %d menu items and removed %d stale items",
        len(changed),
        len(stale_ids),
    )
    return len(changed)


def update_menu_item_calories(
    food_item_id: str,
    calories: int,
    estimation_method: str = "estimated",
) -> bool:
    """Update only calories and their estimation method for a menu item."""
    if not isinstance(food_item_id, str) or not food_item_id.strip():
        raise ValueError("food_item_id must be a non-empty string.")
    if isinstance(calories, bool) or not isinstance(calories, int):
        raise TypeError("calories must be an integer.")
    if calories < 0:
        raise ValueError("calories must not be negative.")
    if estimation_method not in {"provided", "estimated"}:
        raise ValueError("estimation_method must be 'provided' or 'estimated'.")

    response = (
        create_supabase_client()
        .rpc(
            "update_menu_item_calories",
            {
                "food_item_id": food_item_id,
                "new_calories": calories,
                "estimation_method": estimation_method,
            },
        )
        .execute()
    )
    data = response.data
    if isinstance(data, list):
        return bool(data and data[0])
    return bool(data)
