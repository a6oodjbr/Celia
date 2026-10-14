from dataclasses import dataclass, field
from typing import Any

from src.dtos.customization import CustomizationDTO


@dataclass
class FoodDTO:
    id: str
    name: str
    slug: str
    category: str
    description: str
    calories: int
    image: str
    ingredients: list[str] = field(default_factory=list)
    price: float = 0.0
    tags: list[str] = field(default_factory=list)
    popular: bool = False
    customizations: list[CustomizationDTO] = field(default_factory=list)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "FoodDTO":
        return cls(
            id=str(data["id"]),
            name=str(data["name"]),
            slug=str(data["slug"]),
            category=str(data["category"]),
            description=str(data["description"]),
            price=float(data.get("price", 0)),
            calories=int(data.get("calories", 0)),
            image=str(data.get("image", "")),
            ingredients=[
                str(ingredient)
                for ingredient in data.get("ingredients", [])
                if isinstance(ingredient, str)
            ],
            tags=[str(tag) for tag in data.get("tags", []) if isinstance(tag, str)],
            popular=bool(data.get("popular", False)),
            customizations=[
                CustomizationDTO.from_dict(customization)
                for customization in data.get("customizations", [])
                if isinstance(customization, dict)
            ],
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "slug": self.slug,
            "category": self.category,
            "description": self.description,
            "price": self.price,
            "calories": self.calories,
            "image": self.image,
            "ingredients": self.ingredients,
            "tags": self.tags,
            "popular": self.popular,
            "customizations": [
                customization.to_dict() for customization in self.customizations
            ],
        }
