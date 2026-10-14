"""Ingredient extraction using the ingredient-parser NLP package."""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)


def extract_ingredients(description: str) -> list[str]:
    """Extract ingredient names from a food description.

    The parser returns structured ``IngredientText`` objects; only their text
    values are persisted so the menu data stays JSON/CSV friendly.
    """
    if not description.strip():
        return []

    try:
        from ingredient_parser import parse_ingredient
    except ImportError as exc:
        raise RuntimeError(
            "ingredient-parser-nlp is required; install dependencies with "
            "'python -m pip install -r requirements.txt'"
        ) from exc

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
