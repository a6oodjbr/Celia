import logging
import re
from typing import Any
from urllib.parse import urljoin

import chompjs
import requests

from src.dtos.food import FoodDTO
from src.services.ingredient_service import extract_ingredients

logger = logging.getLogger(__name__)

URL = "https://foodnevercome.com/_next/static/chunks/1rg2lu21z1kpv.js"
BASE_URL = "https://foodnevercome.com"

_CUSTOMIZATION_MARKERS = {
    "Pizza": "pizza-size",
    "Burgers": "burger-cook",
    "Pasta": "pasta-style",
    "Fried Chicken": "chicken-dip",
}


def _find_balanced_array(js: str, start: int) -> str:
    """Return the JavaScript array beginning at ``start``."""
    if start >= len(js) or js[start] != "[":
        raise ValueError("Expected an array in the JavaScript bundle.")

    depth = 0
    in_string = False
    escaped = False

    for index in range(start, len(js)):
        char = js[index]
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            continue

        if char == '"':
            in_string = True
        elif char == "[":
            depth += 1
        elif char == "]":
            depth -= 1
            if depth == 0:
                return js[start : index + 1]

    raise RuntimeError("Could not locate the end of the JavaScript array.")


def _extract_array(js: str, match: re.Match[str]) -> list[dict[str, Any]]:
    array_start = js.rfind("[", 0, match.start())
    if array_start == -1:
        raise RuntimeError("Could not locate the start of a customization array.")

    try:
        values = chompjs.parse_js_object(_find_balanced_array(js, array_start))
    except (ValueError, TypeError) as exc:
        raise RuntimeError("Could not parse a customization array.") from exc

    if not isinstance(values, list) or not all(
        isinstance(value, dict) for value in values
    ):
        raise TypeError("The customization data is not a list of objects.")
    return values


def _extract_customizations(js: str) -> dict[str, list[dict[str, Any]]]:
    customizations: dict[str, list[dict[str, Any]]] = {}
    for category, marker in _CUSTOMIZATION_MARKERS.items():
        match = re.search(rf'id:"{re.escape(marker)}"', js)
        if match:
            customizations[category] = _extract_array(js, match)
    return customizations


def _extract_foods(js: str) -> list[dict[str, Any]]:
    match = re.search(r'"foods"\s*,\s*0\s*,\s*\[', js)
    if not match:
        raise RuntimeError("Could not find the foods array; website structure may have changed.")

    foods_start = match.end() - 1
    foods = chompjs.parse_js_object(_find_balanced_array(js, foods_start))
    if not isinstance(foods, list) or not all(
        isinstance(food, dict) for food in foods
    ):
        raise TypeError("The extracted foods data is not a list of objects.")
    if not foods:
        raise RuntimeError("The foods array is empty; refusing to replace existing data.")
    return foods


def scrape_foods(url: str = URL, base_url: str = BASE_URL) -> list[FoodDTO]:
    """Fetch menu items and return typed food DTOs."""
    logger.info("Starting menu scrape from %s", url)
    try:
        response = requests.get(url, timeout=30)
        logger.info("Received response from scraping URL: HTTP %s", response.status_code)
        response.raise_for_status()
        js = response.text
        logger.info("Downloaded JavaScript bundle: %d characters", len(js))

        foods = _extract_foods(js)
        logger.info("Extracted food records: %d", len(foods))
        category_customizations = _extract_customizations(js)
        logger.info(
            "Extracted customization templates for categories: %s",
            ", ".join(sorted(category_customizations)) or "none",
        )

        for food in foods:
            if food.get("image"):
                food["image"] = urljoin(base_url, food["image"])

            food["ingredients"] = extract_ingredients(
                str(food.get("description", ""))
            )

            customizations = food.get("modifierGroups")
            if not isinstance(customizations, list):
                customizations = category_customizations.get(food.get("category"), [])
            food["customizations"] = customizations

        result = []
        for food in foods:
            try:
                result.append(FoodDTO.from_dict(food))
            except (TypeError, ValueError, KeyError):
                logger.exception(
                    "Could not convert food record to DTO: id=%s category=%s",
                    food.get("id"),
                    food.get("category"),
                )
                raise
        logger.info("Converted extracted records into %d food DTOs", len(result))
        logger.info("Scrape completed successfully: %d food items", len(result))
        return result
    except (requests.RequestException, ValueError, TypeError, RuntimeError, KeyError):
        logger.exception("Menu scrape failed; existing output files were not changed")
        raise
