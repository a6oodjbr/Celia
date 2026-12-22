from pydantic import BaseModel, Field


class OrderResponse(BaseModel):
    user_id: str
    session_id: str
    status: str
    items: list[dict[str, object]]
    order_id: str | None = None


class OrderItemUpdate(BaseModel):
    name: str = Field(min_length=1)
    quantity: int = Field(gt=0, le=100)
    customizations: list[str] = []


class OrderStatusUpdate(BaseModel):
    estimated_minutes: int | None = Field(default=None, ge=1, le=240)
    status: str


class PersistedOrderResponse(BaseModel):
    id: str
    user_id: str
    status: str
    submitted_at: str
    auto_ready_at: str | None = None
    estimated_minutes: int | None = None
    table_number: int | None = None
    order_items: list[dict[str, object]] = []


class AdminOrderCreate(BaseModel):
    table_number: int = Field(ge=1)
    customer_phone: str = Field(min_length=1, max_length=30)
    items: list[OrderItemUpdate] = Field(min_length=1)
