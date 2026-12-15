"""Order endpoints for an active chatbot session."""

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel

from src.api.dependencies import sessions

router = APIRouter(prefix="/orders", tags=["orders"])


class OrderResponse(BaseModel):
    user_id: str
    session_id: str
    status: str
    items: list[dict[str, object]]
    order_id: str | None = None


def _response(user_id: str, session_id: str) -> OrderResponse:
    chatbot = sessions.get(user_id, session_id)
    return OrderResponse(
        user_id=user_id,
        session_id=session_id,
        status=chatbot.order["status"],
        items=[dict(item) for item in chatbot.order["items"]],
        order_id=chatbot.order_id,
    )


@router.get("/{user_id}", response_model=OrderResponse)
def get_order(
    user_id: str,
    session_id: str = Query(default="default", min_length=1),
) -> OrderResponse:
    if not user_id.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="user_id is required.")
    return _response(user_id, session_id)


@router.post("/{user_id}/submit", response_model=OrderResponse)
def submit_order(
    user_id: str,
    session_id: str = Query(default="default", min_length=1),
) -> OrderResponse:
    chatbot = sessions.get(user_id, session_id)
    if not chatbot.order["items"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An order must contain at least one item.",
        )
    if chatbot.order["status"] == "submitted":
        return _response(user_id, session_id)

    try:
        chatbot.order_id = chatbot.order_saver(user_id, list(chatbot.order["items"]))
        chatbot.order["status"] = "submitted"
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The order service is temporarily unavailable.",
        ) from exc
    return _response(user_id, session_id)
