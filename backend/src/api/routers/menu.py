"""Menu endpoints backed by Supabase."""

from typing import Any

from fastapi import APIRouter, HTTPException, status

from src.services.supabase.client import create_supabase_client

router = APIRouter(prefix="/menu", tags=["menu"])


def _get_menu_items() -> list[dict[str, Any]]:
    """Return every food item from the restaurant's menu_items table."""
    try:
        response = (
            create_supabase_client()
            .table("menu_items")
            .select(
                "id,name,category,description,price,calories,image,ingredients,tags,popular,customizations"
            )
            .execute()
        )
        rows = response.data or []
        items = sorted(
            (_normalize_food_item(row) for row in rows if isinstance(row, dict)),
            key=lambda item: str(item.get("name", "")).casefold(),
        )
        return items
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The menu service is temporarily unavailable.",
        ) from exc


def _normalize_food_item(row: dict[str, Any]) -> dict[str, Any]:
    """Map menu_items records to the fields used by both frontend clients."""
    item = dict(row)
    item["name"] = row.get("name") or row.get("food_name") or row.get("title") or "Menu item"
    item["description"] = row.get("description") or row.get("details") or ""
    item["category"] = row.get("category") or row.get("type") or "Other"
    item["price"] = row.get("price") or row.get("cost") or 0
    item["image"] = row.get("image") or row.get("image_url") or row.get("photo") or ""
    item["tags"] = row.get("tags") if isinstance(row.get("tags"), list) else []
    item["popular"] = bool(row.get("popular", False))
    return item


@router.get("")
def get_menu() -> list[dict[str, Any]]:
    return _get_menu_items()


@router.get("/items")
def get_all_menu_items() -> list[dict[str, Any]]:
    """Return every food item currently stored in the database."""
    return _get_menu_items()
