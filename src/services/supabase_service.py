"""Supabase persistence and semantic search for menu items."""

import logging
from collections.abc import Sequence
from typing import Any

import requests

from src.config.settings import settings
from src.dtos.food import FoodDTO

logger = logging.getLogger(__name__)

_DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001"
_EMBEDDING_DIMENSIONS = 1536


def is_supabase_configured() -> bool:
    """Return whether the required Supabase and Gemini settings are available."""
    return settings.supabase_configured


def check_supabase_connection() -> None:
    """Check Supabase without reading or writing application data."""
    if not settings.supabase_connection_configured:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env."
        )

    response = requests.get(
        f"{settings.supabase_url.rstrip('/')}/rest/v1/",
        headers={
            "apikey": settings.supabase_service_role_key,
            "Authorization": f"Bearer {settings.supabase_service_role_key}",
        },
        timeout=20,
    )
    response.raise_for_status()
