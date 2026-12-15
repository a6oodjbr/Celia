from dataclasses import dataclass, field
from typing import Any

from src.dtos.customization import CustomizationDTO


@dataclass
class FoodDTO:
    id: str
    name: str = ""
    slug: str = ""
    category: str = ""
    description: str = ""
    calories: int = 0
    calories_estimation_method: str = "provided"
    image: str = ""
    ingredients: list[str] = field(default_factory=list)
    price: float = 0.0
    price_estimation_method: str = "provided"
    tags: list[str] = field(default_factory=list)
    popular: bool = False
    customizations: list[CustomizationDTO] = field(default_factory=list)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "FoodDTO":
        return cls(
            id=str(data["id"]),
            name=str(data["name"]).lower(),
            slug=str(data["slug"]).lower(),
            category=str(data["category"]).lower(),
            description=str(data["description"]).lower(),
            calories=int(data.get("calories", 0)),
            calories_estimation_method=str(
                data.get("calories_estimation_method", "provided")
            ),
            price=float(data.get("price", 0)),
            price_estimation_method=str(data.get("price_estimation_method", "provided")),
            image=str(data.get("image", "")),
            ingredients=[
                str(ingredient).lower()
                for ingredient in data.get("ingredients", [])
                if isinstance(ingredient, str)
            ],
            tags=[str(tag).lower() for tag in data.get("tags", []) if isinstance(tag, str)],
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
            "calories": self.calories,
            "calories_estimation_method": self.calories_estimation_method,
            "price": self.price,
            "price_estimation_method": self.price_estimation_method,
            "image": self.image,
            "ingredients": self.ingredients,
            "tags": self.tags,
            "popular": self.popular,
            "customizations": [
                customization.to_dict() for customization in self.customizations
            ],
        }
