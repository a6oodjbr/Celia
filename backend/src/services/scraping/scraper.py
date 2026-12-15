import logging
import re
from typing import Any
from urllib.parse import urljoin

import chompjs
import requests

from src.config.settings import settings
from src.services.scraping.url_service import BASE_URL, get_foods_js_url


logger = logging.getLogger(__name__)
URL = get_foods_js_url()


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
    """Extract the array immediately preceding a marker match."""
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
    """Extract category customization data from the JavaScript bundle."""
    customizations: dict[str, list[dict[str, Any]]] = {}
    for category, marker in _CUSTOMIZATION_MARKERS.items():
        match = re.search(rf'id:"{re.escape(marker)}"', js)
        if match:
            customizations[category] = _extract_array(js, match)
    return customizations


def _extract_foods(js: str) -> list[dict[str, Any]]:
    """Extract food records from the JavaScript bundle."""
    match = re.search(r'"foods"\s*,\s*0\s*,\s*\[', js)
    if not match:
        raise RuntimeError(
            "Could not find the foods array; website structure may have changed."
        )

    foods_start = match.end() - 1
    foods = chompjs.parse_js_object(_find_balanced_array(js, foods_start))
    if not isinstance(foods, list) or not all(isinstance(food, dict) for food in foods):
        raise TypeError("The extracted foods data is not a list of objects.")
    if not foods:
        raise RuntimeError("The foods array is empty; refusing to replace existing data.")
    return foods


def scrape_foods(url: str = URL, base_url: str = BASE_URL) -> list[dict[str, Any]]:
    """Scrape menu items and return raw food dictionaries."""
    logger.info("Starting menu scrape from %s", url)

    try:
        response = requests.get(url, timeout=settings.request_timeout)
        response.raise_for_status()
        js = response.text

        foods = _extract_foods(js)
        category_customizations = _extract_customizations(js)

        logger.debug("Extracted %d food records", len(foods))

        for food in foods:
            if food.get("image"):
                food["image"] = urljoin(base_url, food["image"])

            customizations = food.get("modifierGroups")
            if not isinstance(customizations, list):
                customizations = category_customizations.get(food.get("category"), [])

            food["customizations"] = customizations

        logger.info("Scraping completed with %d raw food items", len(foods))
        return foods

    except (requests.RequestException, ValueError, TypeError, RuntimeError, KeyError):
        logger.exception("Menu scraping failed")
        raise
