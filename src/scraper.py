import re
from typing import Any
from urllib.parse import urljoin

import chompjs
import requests

URL = "https://foodnevercome.com/_next/static/chunks/1rg2lu21z1kpv.js"
BASE_URL = "https://foodnevercome.com"


def scrape_foods(url: str = URL, base_url: str = BASE_URL) -> list[dict[str, Any]]:
    """Fetch and parse the foods array from the website's JavaScript bundle."""
    response = requests.get(url, timeout=30)
    response.raise_for_status()
    js = response.text

    match = re.search(r'"foods"\s*,\s*0\s*,\s*\[', js)
    if not match:
        raise RuntimeError("Could not find the foods array.")

    start = match.end()
    depth = 1
    in_string = False
    escaped = False
    end = None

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
        elif char in "[{":
            depth += 1
        elif char in "]}":
            depth -= 1
            if depth == 0:
                end = index
                break

    if end is None:
        raise RuntimeError("Could not locate the end of the foods array.")

    foods = chompjs.parse_js_object("[" + js[start : end + 1])
    if not isinstance(foods, list):
        raise TypeError("The extracted data is not a list.")

    for food in foods:
        if not isinstance(food, dict):
            raise TypeError("The extracted foods data contains an invalid item.")
        if food.get("image"):
            food["image"] = urljoin(base_url, food["image"])

    return foods
