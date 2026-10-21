from __future__ import annotations

import logging
from typing import Any

from ingredient_parser import parse_ingredient

from src.dtos.food import FoodDTO

logger = logging.getLogger(__name__)


def _extract_ingredients(description: str) -> list[str]:
    """Extract unique ingredient names from a food description."""
    if not description.strip():
        return []

    parsed = parse_ingredient(description)
    ingredients: list[str] = []
    seen: set[str] = set()

    for ingredient in parsed.name:
        value = ingredient.text.strip()
        key = value.casefold()

        if value and key not in seen:
            ingredients.append(value)
            seen.add(key)

    # logger.debug("Extracted ingredients: %s", ingredients)
    return ingredients


def _remove_duplicate_foods(
    foods: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Remove duplicate foods by ID, keeping the first occurrence."""
    unique_foods: dict[str, dict[str, Any]] = {}

    for food in foods:
        food_id = food.get("id")

        if food_id is None:
            logger.warning("Keeping food without an ID: %s", food.get("name"))
            unique_foods[f"__missing_id_{id(food)}"] = food
            continue

        key = str(food_id)
        if key not in unique_foods:
            unique_foods[key] = food

    removed = len(foods) - len(unique_foods)
    if removed:
        logger.warning("Removed %d duplicate food items", removed)
    return list(unique_foods.values())


def process_foods(foods: list[dict[str, Any]]) -> list[FoodDTO]:
    """Extract ingredients, remove duplicates, and convert foods to DTOs."""
    logger.debug("Processing %d raw food items", len(foods))

    for food in foods:
        food["ingredients"] = _extract_ingredients(
            f"{food.get('description') or ''} {food.get('name') or ''}"
        )

    result = [
        FoodDTO.from_dict(food) for food in _remove_duplicate_foods(foods)
    ]
    logger.debug("Processing completed: %d food DTOs", len(result))
    return result
