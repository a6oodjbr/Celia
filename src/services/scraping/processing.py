from __future__ import annotations

import logging
from typing import Any
import statistics
from collections import defaultdict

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

def _handle_missing_prices(foods: list[dict[str, Any]]) -> None:
    """Fill missing prices using category median or overall median."""

    category_prices = {}

    # Collect prices by category
    for food in foods:
        category = food.get("category")
        price = food.get("price")

        if category and price is not None:
            category_prices.setdefault(category, []).append(price)

    # Calculate overall median
    all_prices = [price for prices in category_prices.values() for price in prices]

    if not all_prices:
        return

    overall_median = statistics.median(all_prices)

    # Fill missing prices
    for food in foods:
        if food.get("price") is None:
            category = food.get("category")
            prices = category_prices.get(category)

            median = statistics.median(prices) if prices else overall_median
            food["price"] = median

            logger.info(f"Set '{food.get('name')}' price to {median:.2f}")


def _has_valid_calories(food: dict[str, Any]) -> bool:
        calories = food.get("calories")
        return (
            isinstance(calories, (int, float))
            and not isinstance(calories, bool)
            and calories >= 0
        )

def _handle_missing_calories(foods: list[dict[str, Any]]) -> None:
    """Fill missing calories using an ingredient inverted index."""

    # Add the default method to every food
    for food in foods:
        food.setdefault("calories_estimation_method", "provided")

    # Keep only foods with originally valid calorie values
    known_foods = [food for food in foods if _has_valid_calories(food)]

    if not known_foods:
        logger.warning("No known calorie values available. Cannot estimate missing calories.")

    # Build the index using only foods with known calories.
    # Estimated values will never be used as candidates.
    ingredient_index: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for food in known_foods:
        for ingredient in food.get("ingredients", []):
            if isinstance(ingredient, str) and ingredient.strip():
                key = ingredient.strip().lower()
                ingredient_index[key].append(food)

    # Calculate the overall median as the final fallback
    overall_median = statistics.median(food["calories"] for food in known_foods)

    # Fill missing or invalid calories
    for food in foods:
        if _has_valid_calories(food):
            continue

        candidates = {}

        # Find known foods sharing any ingredient
        for ingredient in food.get("ingredients", []):
            if isinstance(ingredient, str) and ingredient.strip():
                key = ingredient.strip().lower()

                for other in ingredient_index.get(key, []):
                    candidates[id(other)] = other

        # Prefer foods in the same category and sharing ingredients
        same_category = [
            other
            for other in candidates.values()
            if food.get("category") and other.get("category") == food.get("category")
        ]

        if same_category:
            pool = same_category
            method = "same category and shared ingredients"

        elif candidates:
            pool = list(candidates.values())
            method = "shared ingredients"

        else:
            # Fall back to known foods in the same category
            category_foods = [
                other
                for other in known_foods
                if food.get("category")
                and other.get("category") == food.get("category")
            ]

            if category_foods:
                pool = category_foods
                method = "same category"
            else:
                food["calories"] = round(overall_median)
                food["calories_estimation_method"] = "overall median"
                continue

        food["calories"] = round(statistics.median(other["calories"] for other in pool))
        food["calories_estimation_method"] = method

        logger.info(
            "%s: %d calories (%s)",
            food.get("name"),
            food["calories"],
            method,
        )


def process_foods(foods: list[dict[str, Any]]) -> list[FoodDTO]:
    """Extract ingredients, remove duplicates, and convert foods to DTOs."""
    logger.debug("Processing %d raw food items", len(foods))

    for food in foods:
        food["ingredients"] = _extract_ingredients(
            f"{food.get('description') or ''} {food.get('name') or ''}"
        )

    _handle_missing_prices(foods)
    _handle_missing_calories(foods)

    result = [
        FoodDTO.from_dict(food) for food in _remove_duplicate_foods(foods)
    ]
    logger.debug("Processing completed: %d food DTOs", len(result))
    return result
