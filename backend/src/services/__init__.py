"""Public service APIs for scraping, processing, and persistence."""

from src.services.observability import configure_scraping_logging
from src.services.evaluation import (
    collect_case_actuals,
    collect_dataset_actuals,
    evaluate_candidate_counts,
    evaluate_dataset,
    load_agent_dataset,
    populate_dataset_actuals,
)
from src.services.pipeline import run_menu_pipeline
from src.services.scraping import process_foods, scrape_foods
from src.services.storage import save_to_json
from src.services.supabase import (
    check_supabase_connection,
    is_supabase_configured,
    retrieve_menu,
    sync_foods_to_supabase,
)

__all__ = [
    "configure_scraping_logging",
    "evaluate_candidate_counts",
    "collect_case_actuals",
    "collect_dataset_actuals",
    "load_agent_dataset",
    "populate_dataset_actuals",
    "evaluate_dataset",
    "run_menu_pipeline",
    "process_foods",
    "save_to_json",
    "scrape_foods",
    "is_supabase_configured",
    "check_supabase_connection",
    "retrieve_menu",
    "sync_foods_to_supabase",
]
