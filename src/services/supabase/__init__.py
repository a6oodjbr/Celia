"""Supabase services grouped by responsibility."""

from src.services.supabase.client import (
    check_supabase_connection,
    create_supabase_client,
    is_supabase_configured,
)
from src.services.supabase.indexing import (
    sync_foods_to_supabase,
    update_menu_item_calories,
)
from src.services.supabase.retrieval import retrieve_menu

__all__ = [
    "check_supabase_connection",
    "create_supabase_client",
    "is_supabase_configured",
    "retrieve_menu",
    "sync_foods_to_supabase",
    "update_menu_item_calories",
]
