from dataclasses import dataclass
from typing import Any

@dataclass
class OptionDTO:
    id: str
    name: str
    default: bool = False
    price_delta: float = 0.0

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "OptionDTO":
        return cls(
            id=str(data["id"]),
            name=str(data["name"]).lower(),
            default=bool(data.get("default", False)),
            price_delta=float(data.get("priceDelta", 0)),
        )

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "default": self.default,
            "priceDelta": self.price_delta,
        }
        return data
