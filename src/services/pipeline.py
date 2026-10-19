"""End-to-end menu synchronization pipeline."""

import logging
from collections import Counter

from src.dtos.food import FoodDTO
from src.services.observability import configure_scraping_logging
from src.services.scraping import process_foods, scrape_foods
from src.services.supabase import (
    is_supabase_configured,
    sync_foods_to_supabase,
)

logger = logging.getLogger(__name__)


def run_menu_pipeline() -> None:
    """Scrape, clean, validate, compare, embed, and store the menu."""
    log_folder = configure_scraping_logging()
    logger.info("Started menu pipeline; log folder: %s", log_folder)

    try:
        foods = process_foods(scrape_foods())
        _validate_foods(foods)

        if not is_supabase_configured():
            logger.warning(
                "Supabase sync skipped; configure SUPABASE_URL and "
                "SUPABASE_SERVICE_ROLE_KEY to enable it"
            )
            return

        synced_count = sync_foods_to_supabase(foods)
        _log_summary(foods, synced_count)
        logger.info("Menu pipeline completed successfully")
    except Exception:
        logger.exception("Menu pipeline failed")
        raise


def _validate_foods(foods: list[FoodDTO]) -> None:
    """Reject invalid records before they reach the database."""
    missing_ids = [food.name for food in foods if not food.id.strip()]
    if missing_ids:
        raise ValueError(f"Menu items must have IDs: {missing_ids}")


def _log_summary(foods: list[FoodDTO], synced_count: int) -> None:
    logger.info("Processed %d food items", len(foods))
    logger.info("Synchronized %d new or changed items", synced_count)
    logger.info("Total categories: %d", len(Counter(food.category for food in foods)))
