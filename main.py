import argparse
import logging
from collections import Counter
from collections.abc import Sequence

from src.services.observability import configure_scraping_logging
from src.services.scraping import process_foods, scrape_foods
from src.services.scheduling import run_weekly_scheduler
from src.services.storage import save_to_csv, save_to_json
from src.services.supabase import (
    check_supabase_connection,
    is_supabase_configured,
    sync_foods_to_supabase,
)

logger = logging.getLogger(__name__)


def run_scrape() -> None:
    """Scrape, process, and save menu data."""
    log_folder = configure_scraping_logging()
    logger.info("Started scraping; log folder: %s", log_folder)

    try:
        foods = process_foods(scrape_foods())

        logger.info("Processed %d food items", len(foods))

        save_to_json("data/menu.json", foods)
        save_to_csv("data/menu.csv", foods)

        if is_supabase_configured():
            synced_count = sync_foods_to_supabase(foods)
            logger.info("Synced %d menu items to Supabase", synced_count)
            print("Supabase sync completed successfully")
        else:
            print(
                "Supabase sync skipped; set SUPABASE_URL, "
                "SUPABASE_SERVICE_ROLE_KEY"
                " to enable it")
            logger.info(
                "Supabase sync skipped; set SUPABASE_URL, "
                "SUPABASE_SERVICE_ROLE_KEY to enable it"
            )

        logger.info("Saved menu data successfully")

        counts = Counter(food.category for food in foods)
        logger.info("Total items: %d", len(foods))
        logger.info("Unique categories: %d", len(counts))

        for category, count in sorted(counts.items()):
            logger.info("%s: %d items", category, count)

        logger.info("First item: %s", foods[0].id if foods else "None")
        logger.info("Scraping completed successfully")

    except Exception:
        logger.exception("Scraping or menu update failed")


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Keep menu data up to date.")
    parser.add_argument(
        "--once",
        action="store_true",
        help="Run once instead of scheduling weekly scrapes",
    )
    parser.add_argument(
        "--check-supabase",
        action="store_true",
        help="Check Supabase connectivity without reading or writing menu data",
    )
    args = parser.parse_args(argv)

    if args.check_supabase:
        try:
            check_supabase_connection()
        except Exception as exc:
            logger.error("Supabase connection check failed: %s", exc)
            raise SystemExit(1) from exc
        print("Supabase connection successful.")
        return

    if args.once:
        run_scrape()
        return

    logger.info("Weekly scraping enabled")

    try:
        run_weekly_scheduler(run_scrape)
    except KeyboardInterrupt:
        logger.info("Shutdown requested")


if __name__ == "__main__":
    main()
