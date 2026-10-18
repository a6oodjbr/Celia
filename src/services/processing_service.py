from __future__ import annotations

import logging
from typing import Any

from ingredient_parser import parse_ingredient

from src.dtos.food import FoodDTO

logger = logging.getLogger(__name__)


def _extract_ingredients(description: str) -> list[str]:
    """Extract unique ingredient names from a food description.

    Args:
        description (str): The food description to extract ingredients from.

    Returns:
        list[str]: A list of unique ingredient names.
    """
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

    logger.debug("Extracted ingredients: %s", ingredients)
    return ingredients


def _remove_duplicate_foods(
    foods: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Remove duplicate foods by ID, keeping the first occurrence.

    Args:
        foods (list[dict[str, Any]]): A list of food dictionaries.

    Returns:
        list[dict[str, Any]]: A list of unique food dictionaries.
    """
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
    logger.info("Removed %d duplicate food items", removed)

    return list(unique_foods.values())


def process_foods(foods: list[dict[str, Any]]) -> list[FoodDTO]:
    """Extract ingredients, remove duplicate foods, and convert to DTOs.

    Args:
        foods (list[dict[str, Any]]): A list of raw food dictionaries.

    Returns:
        list[FoodDTO]: A list of processed food DTOs.
    """
    logger.info("Processing %d raw food items", len(foods))

    for food in foods:
        food["ingredients"] = _extract_ingredients(str(food.get("description") or "") + " " + str(food.get("name") or ""))

    foods = _remove_duplicate_foods(foods)

    result = [FoodDTO.from_dict(food) for food in foods]

    logger.info("Processing completed: %d food DTOs", len(result))
    return result
