"""Public service APIs for scraping, processing, and persistence."""

from src.services.observability import configure_scraping_logging
from src.services.pipeline import run_menu_pipeline
from src.services.scraping import process_foods, scrape_foods
from src.services.storage import save_to_csv, save_to_json
from src.services.supabase import (
    check_supabase_connection,
    is_supabase_configured,
    search_menu_items,
    search_menu_items_exact,
    search_menu_items_hybrid,
    sync_foods_to_supabase,
)

__all__ = [
    "configure_scraping_logging",
    "run_menu_pipeline",
    "process_foods",
    "save_to_csv",
    "save_to_json",
    "scrape_foods",
    "is_supabase_configured",
    "check_supabase_connection",
    "search_menu_items",
    "search_menu_items_exact",
    "search_menu_items_hybrid",
    "sync_foods_to_supabase",
]
