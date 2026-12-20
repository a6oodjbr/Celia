"""Menu endpoints backed by Supabase."""

import asyncio
import logging
from collections.abc import Iterable
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from src.api import admin_auth
from fastapi import Depends, APIRouter, HTTPException, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field

from src.services.supabase.client import create_supabase_client
from src.dtos.food import FoodDTO
from src.services.supabase.embeddings import embed_documents

router = APIRouter(prefix="/menu", tags=["menu"])
logger = logging.getLogger(__name__)


class MenuItemPayload(BaseModel):
    name_ar: str | None = None
    description_ar: str | None = None
    available: bool = True
    name: str | None = Field(default=None, min_length=1)
    category: str | None = Field(default=None, min_length=1)
    description: str | None = None
    price: float | None = Field(default=None, ge=0)
    calories: int | None = Field(default=None, ge=0)
    image: str | None = None
    ingredients: list[str] | None = None
    tags: list[str] | None = None
    popular: bool | None = None
    customizations: list[dict[str, Any]] | None = None


class MenuRealtime:
    def __init__(self) -> None:
        self.connections: set[WebSocket] = set()

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.connections.add(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        self.connections.discard(websocket)

    async def publish(self, action: str, item: dict[str, Any]) -> None:
        payload = {"type": "menu.updated", "action": action, "item": item}
        for websocket in list(self.connections):
            try:
                await websocket.send_json(payload)
            except Exception:
                self.disconnect(websocket)


menu_realtime = MenuRealtime()


def _get_menu_items() -> list[dict[str, Any]]:
    """Return every food item from the restaurant's menu_items table."""
    try:
        response = (
            create_supabase_client()
            .table("menu_items")
            .select(
                "id,name,slug,category,description,price,calories,calories_estimation_method,price_estimation_method,image,ingredients,tags,popular,customizations,updated_at,name_ar,description_ar,available"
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


def _slug(name: str) -> str:
    return "-".join("".join(character.lower() if character.isalnum() else " " for character in name).split()) or str(uuid4())


def _item_embedding(row: dict[str, Any]) -> list[float]:
    return embed_documents([FoodDTO.from_dict(row)])[0]


def _menu_row(item_id: str, payload: MenuItemPayload) -> dict[str, Any]:
    if payload.name is None or payload.category is None:
        raise HTTPException(status_code=422, detail="name and category are required")
    row = {
        "id": item_id,
        "name_ar": payload.name_ar, "description_ar": payload.description_ar, "available": payload.available,
        "name": payload.name.strip(),
        "slug": _slug(payload.name),
        "category": payload.category.strip(),
        "description": payload.description or "",
        "price": payload.price if payload.price is not None else 0,
        "calories": payload.calories if payload.calories is not None else 0,
        "calories_estimation_method": "provided",
        "price_estimation_method": "provided",
        "image": payload.image or "",
        "ingredients": payload.ingredients or [],
        "tags": payload.tags or [],
        "popular": payload.popular if payload.popular is not None else False,
        "customizations": payload.customizations or [],
    }
    row["embedding"] = _item_embedding(row)
    return row


def _publish_menu(action: str, item: dict[str, Any]) -> None:
    try:
        asyncio.get_running_loop().create_task(menu_realtime.publish(action, _normalize_food_item(item)))
    except RuntimeError:
        logger.debug("No event loop available for menu notification")


@router.websocket("/ws")
async def menu_events(websocket: WebSocket) -> None:
    await menu_realtime.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        menu_realtime.disconnect(websocket)


@router.get("")
def get_menu() -> list[dict[str, Any]]:
    return _get_menu_items()


@router.get("/items")
def get_all_menu_items() -> list[dict[str, Any]]:
    """Return every food item currently stored in the database."""
    return _get_menu_items()


@router.post("/items", dependencies=[Depends(admin_auth.require_admin)])
async def create_menu_item(payload: MenuItemPayload) -> dict[str, Any]:
    if payload.name is None:
        raise HTTPException(status_code=422, detail="name is required")
    item_id = _slug(payload.name)
    try:
        row = create_supabase_client().table("menu_items").insert(_menu_row(item_id, payload)).execute().data[0]
        _publish_menu("created", row)
        return _normalize_food_item(row)
    except Exception as exc:
        logger.exception("Unable to create menu item")
        raise HTTPException(status_code=503, detail="The menu service is temporarily unavailable.") from exc


@router.patch("/items/{item_id}", dependencies=[Depends(admin_auth.require_admin)])
async def edit_menu_item(item_id: str, payload: MenuItemPayload) -> dict[str, Any]:
    try:
        client = create_supabase_client()
        existing = client.table("menu_items").select("*").eq("id", item_id).execute().data or []
        if not existing:
            raise HTTPException(status_code=404, detail="Menu item not found.")
        current = existing[0]
        changes = payload.model_dump(exclude_unset=True)
        for field in ("name", "category"):
            if field in changes and isinstance(changes[field], str):
                changes[field] = changes[field].strip()
        searchable_fields = {"name", "category", "description", "ingredients", "tags"}
        merged = {**current, **changes}
        update = {field: value for field, value in changes.items() if field in {
            "name", "category", "description", "price", "calories", "image",
            "ingredients", "tags", "popular", "customizations", "name_ar", "description_ar", "available",
        }}
        if searchable_fields.intersection(changes):
            update["embedding"] = _item_embedding(merged)
        update["updated_at"] = datetime.now(timezone.utc).isoformat()
        row = client.table("menu_items").update(update).eq("id", item_id).execute().data
        _publish_menu("updated", row[0])
        return _normalize_food_item(row[0])
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unable to update menu item %s", item_id)
        raise HTTPException(status_code=503, detail="The menu service is temporarily unavailable.") from exc


@router.delete("/items/{item_id}", status_code=204, dependencies=[Depends(admin_auth.require_admin)])
async def remove_menu_item(item_id: str) -> None:
    try:
        client = create_supabase_client()
        existing = client.table("menu_items").select("id,name,category,description,price,calories,image,ingredients,tags,popular,customizations").eq("id", item_id).execute().data or []
        if not existing:
            raise HTTPException(status_code=404, detail="Menu item not found.")
        client.table("menu_items").delete().eq("id", item_id).execute()
        _publish_menu("deleted", existing[0])
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unable to delete menu item %s", item_id)
        raise HTTPException(status_code=503, detail="The menu service is temporarily unavailable.") from exc
