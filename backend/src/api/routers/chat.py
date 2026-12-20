"""Chat endpoints."""

import logging

from src.api.routers.tables import check_session, require_table
from fastapi import Depends, APIRouter, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from src.api.dependencies import sessions
from src.api.routers.menu import get_all_menu_items
from src.api.routers.orders import publish_order
from src.services.supabase.orders import list_orders

router = APIRouter(prefix="/chat", tags=["chat"])
logger = logging.getLogger(__name__)


class ChatRequest(BaseModel):
    user_id: str = Field(min_length=1)
    message: str = Field(min_length=1)
    session_id: str = Field(default="default", min_length=1)


class ChatResponse(BaseModel):
    answer: str
    recommendations: list[dict[str, object]]
    session_id: str
    order_status: str
    order_items: list[dict[str, object]]
    order_id: str | None = None
    conversation_id: str | None = None
    conversation_summary: str


def _order_items_with_menu_ids(items: list[dict[str, object]]) -> list[dict[str, object]]:
    """Attach the canonical menu id so clients never have to identify items by price/name."""
    if not items:
        return []
    try:
        menu_items = get_all_menu_items()
    except Exception:
        menu_items = []
    by_name = {
        str(item.get("name", "")).strip().casefold(): str(item.get("id"))
        for item in menu_items
        if item.get("name") and item.get("id")
    }
    enriched: list[dict[str, object]] = []
    for item in items:
        row = dict(item)
        item_id = by_name.get(str(row.get("name", "")).strip().casefold())
        if item_id:
            row["menu_item_id"] = item_id
        enriched.append(row)
    return enriched


@router.post("", response_model=ChatResponse)
async def chat(request: ChatRequest, table: int = Depends(require_table)) -> ChatResponse:
    check_session(table, request.session_id)
    try:
        def process_message():
            chatbot = sessions.get(request.user_id, request.session_id)
            previous_id = chatbot.order_id
            answer_text = chatbot.chat(request.message)
            return chatbot, previous_id, answer_text

        chatbot, previous_order_id, answer = await run_in_threadpool(process_message)
        if chatbot.order_id and chatbot.order_id != previous_order_id:
            try:
                rows = await run_in_threadpool(list_orders, request.user_id)
                order = next((row for row in rows if str(row["id"]) == chatbot.order_id), None)
                if order:
                    publish_order(order, "order.new")
            except Exception:
                logger.exception("Unable to publish the new chat order event")
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Chat request failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The chat service is temporarily unavailable.",
        ) from exc

    enriched_items = await run_in_threadpool(
        _order_items_with_menu_ids,
        [dict(item) for item in chatbot.order["items"]],
    )
    return ChatResponse(
        answer=answer,
        recommendations=[dict(item) for item in chatbot.last_recommendations],
        session_id=request.session_id,
        order_status=chatbot.order["status"],
        order_items=enriched_items,
        order_id=chatbot.order_id,
        conversation_id=chatbot.conversation_id,
        conversation_summary=chatbot.conversation_summary,
    )
