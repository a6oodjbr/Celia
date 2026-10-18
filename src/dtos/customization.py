from dataclasses import dataclass, field
from typing import Any

from src.dtos.option import OptionDTO


@dataclass
class CustomizationDTO:
    id: str
    name: str
    required: bool = False
    min_selections: int = 0
    max_selections: int | None = None
    options: list[OptionDTO] = field(default_factory=list)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "CustomizationDTO":
        return cls(
            id=str(data["id"]),
            name=str(data["name"]).lower(),
            required=bool(data.get("required", False)),
            min_selections=int(data.get("minSelections", 0)),
            max_selections=(
                int(data["maxSelections"])
                if data.get("maxSelections") is not None
                else None
            ),
            options=[
                OptionDTO.from_dict(option)
                for option in data.get("options", [])
                if isinstance(option, dict)
            ],
        )

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "required": self.required,
            "options": [option.to_dict() for option in self.options],
        }
        data["minSelections"] = self.min_selections
        if self.max_selections is not None:
            data["maxSelections"] = self.max_selections
        return data
