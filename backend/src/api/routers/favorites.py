"""Customer menu favorites backed by Supabase."""

from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool

from src.api.routers.orders import publish_customer_event
from src.services.supabase.client import create_supabase_client

router = APIRouter(prefix="/favorites", tags=["favorites"])


@router.get("/{user_id}")
def get_favorites(user_id: str) -> list[str]:
    rows = create_supabase_client().table("customer_favorites").select("menu_item_id").eq("user_id", user_id).execute().data or []
    return [str(row["menu_item_id"]) for row in rows]


@router.put("/{user_id}/{menu_item_id}")
async def add_favorite(user_id: str, menu_item_id: str) -> dict[str, str]:
    try:
        await run_in_threadpool(lambda: create_supabase_client().table("customer_favorites").upsert({"user_id": user_id, "menu_item_id": menu_item_id}).execute())
        await publish_customer_event(user_id, {"type": "favorite.updated", "action": "added", "menu_item_id": menu_item_id})
        return {"user_id": user_id, "menu_item_id": menu_item_id}
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Favorites service is temporarily unavailable.") from exc


@router.delete("/{user_id}/{menu_item_id}", status_code=204)
async def remove_favorite(user_id: str, menu_item_id: str) -> None:
    try:
        await run_in_threadpool(lambda: create_supabase_client().table("customer_favorites").delete().eq("user_id", user_id).eq("menu_item_id", menu_item_id).execute())
        await publish_customer_event(user_id, {"type": "favorite.updated", "action": "removed", "menu_item_id": menu_item_id})
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Favorites service is temporarily unavailable.") from exc
