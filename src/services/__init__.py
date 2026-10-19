"""Public service APIs for scraping, processing, scheduling, and persistence."""

from src.services.observability import configure_scraping_logging
from src.services.pipeline import run_menu_pipeline
from src.services.scraping import process_foods, scrape_foods
from src.services.scheduling import run_weekly_scheduler
from src.services.storage import save_to_csv, save_to_json
from src.services.supabase import (
    check_supabase_connection,
    is_supabase_configured,
    search_menu_items,
    sync_foods_to_supabase,
)

__all__ = [
    "configure_scraping_logging",
    "run_menu_pipeline",
    "process_foods",
    "run_weekly_scheduler",
    "save_to_csv",
    "save_to_json",
    "scrape_foods",
    "is_supabase_configured",
    "check_supabase_connection",
    "search_menu_items",
    "sync_foods_to_supabase",
]
