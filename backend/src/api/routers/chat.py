"""Chat endpoints."""

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field

from src.api.dependencies import sessions

router = APIRouter(prefix="/chat", tags=["chat"])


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


@router.post("", response_model=ChatResponse)
def chat(request: ChatRequest) -> ChatResponse:
    try:
        chatbot = sessions.get(request.user_id, request.session_id)
        answer = chatbot.chat(request.message)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The chat service is temporarily unavailable.",
        ) from exc

    return ChatResponse(
        answer=answer,
        recommendations=[dict(item) for item in chatbot.last_recommendations],
        session_id=request.session_id,
        order_status=chatbot.order["status"],
        order_items=[dict(item) for item in chatbot.order["items"]],
        order_id=chatbot.order_id,
        conversation_id=chatbot.conversation_id,
        conversation_summary=chatbot.conversation_summary,
    )
