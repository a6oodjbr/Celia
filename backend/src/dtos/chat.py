from pydantic import BaseModel, Field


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
