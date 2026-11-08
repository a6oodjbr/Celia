"""End-to-end menu synchronization pipeline."""

import logging
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from src.dtos.food import FoodDTO
from src.services.observability import configure_scraping_logging, save_pipeline_run
from src.services.scraping import process_foods, scrape_foods
from src.services.storage import save_to_json
from src.services.supabase import (
    is_supabase_configured,
    sync_foods_to_supabase,
)

logger = logging.getLogger(__name__)
MENU_OUTPUT_PATH = Path(__file__).resolve().parents[2] / "data" / "main" / "menu.json"


def run_menu_pipeline() -> None:
    """Scrape, clean, validate, compare, embed, and store the menu."""
    log_folder = configure_scraping_logging()
    started_at = datetime.now(timezone.utc)
    scraped_count = 0
    processed_count = 0
    rejected_count = 0
    synced_count = 0
    category_count = 0
    status = "failed"
    error: str | None = None
    logger.info("Started menu pipeline; log folder: %s", log_folder)

    try:
        scraped_foods = scrape_foods()
        scraped_count = len(scraped_foods)
        foods = process_foods(scraped_foods)
        processed_count = len(foods)
        rejected_count = max(scraped_count - processed_count, 0)
        category_count = len(Counter(food.category for food in foods))
        _validate_foods(foods)
        save_to_json(MENU_OUTPUT_PATH, foods)

        if not is_supabase_configured():
            logger.warning(
                "Supabase sync skipped; configure SUPABASE_URL and "
                "SUPABASE_SERVICE_ROLE_KEY to enable it"
            )
            status = "skipped"
            return

        synced_count = sync_foods_to_supabase(foods)
        _log_summary(foods, synced_count)
        status = "success"
        logger.info("Menu pipeline completed successfully")
    except Exception as exc:
        error = f"{type(exc).__name__}: {exc}"
        logger.exception("Menu pipeline failed")
        raise
    finally:
        save_pipeline_run(
            run_id=log_folder.name,
            started_at=started_at,
            status=status,
            scraped_items=scraped_count,
            processed_items=processed_count,
            rejected_items=rejected_count,
            synchronized_items=synced_count,
            category_count=category_count,
            error=error,
        )


def _validate_foods(foods: list[FoodDTO]) -> None:
    """Reject invalid records before they reach the database."""
    missing_ids = [food.name for food in foods if not food.id.strip()]
    if missing_ids:
        raise ValueError(f"Menu items must have IDs: {missing_ids}")


def _log_summary(foods: list[FoodDTO], synced_count: int) -> None:
    logger.info("Processed %d food items", len(foods))
    logger.info("Synchronized %d new or changed items", synced_count)
    logger.info("Total categories: %d", len(Counter(food.category for food in foods)))
