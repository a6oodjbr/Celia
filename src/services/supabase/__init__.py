"""Supabase services grouped by responsibility."""

from src.services.supabase.client import (
    check_supabase_connection,
    create_supabase_client,
    is_supabase_configured,
)
from src.services.supabase.indexing import sync_foods_to_supabase
from src.services.supabase.retrieval import (
    search_menu_items,
    search_menu_items_exact,
    search_menu_items_hybrid,
)

__all__ = [
    "check_supabase_connection",
    "create_supabase_client",
    "is_supabase_configured",
    "search_menu_items",
    "search_menu_items_exact",
    "search_menu_items_hybrid",
    "sync_foods_to_supabase",
]
