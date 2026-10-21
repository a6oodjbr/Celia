"""Supabase connection management."""
from functools import lru_cache

import requests
from httpx import Client as HttpxClient
from supabase import Client, create_client
from supabase.lib.client_options import SyncClientOptions

from src.config.settings import settings


def is_supabase_configured() -> bool:
    """Return whether the Supabase connection settings are available."""
    return settings.supabase_connection_configured

@lru_cache(maxsize=1)
def create_supabase_client() -> Client:
    """Create a configured Supabase client or raise a clear configuration error."""
    if not settings.supabase_connection_configured:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env."
        )
    options = SyncClientOptions(
        httpx_client=HttpxClient(timeout=settings.supabase_http_timeout, verify=True)
    )
    return create_client(
        settings.supabase_url,
        settings.supabase_service_role_key,
        options=options,
    )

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
            "Authorization": "Bearer "
            + settings.supabase_service_role_key,
        },
        timeout=settings.supabase_rest_timeout,
    )
    response.raise_for_status()
