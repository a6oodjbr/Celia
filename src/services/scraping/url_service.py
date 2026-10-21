import re
from urllib.parse import urljoin

import requests

from src.config.settings import settings


BASE_URL = settings.scraper_base_url


def get_foods_js_url() -> str:
    """Return the URL of the Next.js bundle containing food data."""
    response = requests.get(BASE_URL, timeout=settings.request_timeout)
    response.raise_for_status()
    html = response.text

    pattern = r'"(/_next/static/chunks/[^"]+\.js)"'
    paths = re.findall(pattern, html)
    paths += re.findall(r'\\"(/_next/static/chunks/[^\\"]+\.js)\\"', html)

    for path in dict.fromkeys(paths):
        url = urljoin(BASE_URL, path)
        try:
            js = requests.get(url, timeout=settings.request_timeout)
            if js.ok and '"foods"' in js.text:
                return url
        except requests.RequestException:
            continue

    raise RuntimeError("Could not find a JS bundle containing food data")
