import re
import requests
from urllib.parse import urljoin

BASE_URL = "https://foodnevercome.com/order"


def get_foods_js_url() -> str:
    """ get_foods_js_url retrieves the URL of the JavaScript bundle containing food data from the Next.js page.
 
    Raises:
        RuntimeError: If the JavaScript bundle containing food data cannot be found.

    Returns:
        str: The URL of the JavaScript bundle containing food data.
    """
    response = requests.get(BASE_URL, timeout=30)
    response.raise_for_status()
    html = response.text

    # Find chunks referenced by the Next.js page payload.
    pattern = r'"(/_next/static/chunks/[^"]+\.js)"'
    paths = re.findall(pattern, html)

    # Also catch escaped paths inside Next.js flight data.
    paths += re.findall(
        r'\\\"(/_next/static/chunks/[^\\"]+\.js)\\\"',
        html,
    )

    for path in dict.fromkeys(paths):
        url = urljoin(BASE_URL, path)
        try:
            js = requests.get(url, timeout=30)
            if js.ok and '"foods"' in js.text:
                return url
        except requests.RequestException:
            continue

    raise RuntimeError("Could not find a JS bundle containing food data")
