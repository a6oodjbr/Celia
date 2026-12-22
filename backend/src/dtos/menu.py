from typing import Any

from pydantic import BaseModel, Field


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
