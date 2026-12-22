from typing import Literal, TypedDict


class OrderItem(TypedDict):
    name: str
    quantity: int
    customizations: list[str]


class OrderChange(TypedDict):
    action: Literal["add", "set_quantity", "remove", "set_customizations"]
    name: str
    quantity: int | None
    customizations: list[str]


class OrderState(TypedDict):
    status: Literal["draft", "sent"]
    items: list[OrderItem]
