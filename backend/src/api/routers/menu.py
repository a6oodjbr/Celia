"""Menu endpoints backed by Supabase."""

from typing import Any

from fastapi import APIRouter, HTTPException, status

from src.services.supabase.client import create_supabase_client

router = APIRouter(prefix="/menu", tags=["menu"])


@router.get("")
def get_menu() -> list[dict[str, Any]]:
    """Return the current restaurant menu for customer and admin clients."""
    try:
        response = (
            create_supabase_client()
            .table("menu_items")
            .select(
                "id,name,category,description,price,image,ingredients,tags,popular,customizations"
            )
            .order("name")
            .execute()
        )
        return response.data or []
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The menu service is temporarily unavailable.",
        ) from exc
