import argparse
import logging
from collections import Counter
from collections.abc import Sequence

from src.services.data_saver_service import save_to_csv, save_to_json
from src.services.logging_service import configure_scraping_logging
from src.services.processing_service import process_foods
from src.services.scraper_service import scrape_foods
from src.services.scheduler_service import run_weekly_scheduler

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
    args = parser.parse_args(argv)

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
