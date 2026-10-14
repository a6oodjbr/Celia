import argparse
import logging
from collections import Counter
from collections.abc import Sequence

from src.services.data_saver_service import save_to_csv, save_to_json
from src.services.logging_service import configure_scraping_logging
from src.services.scraper_service import scrape_foods
from src.services.scheduler_service import run_weekly_scheduler

logger = logging.getLogger(__name__)


def run_scrape() -> None:
    """Scrape the menu and atomically update both local data files."""
    log_folder = configure_scraping_logging()
    logger.info("Started scraping run; log folder: %s", log_folder)

    try:
        foods = scrape_foods()
    except Exception:
        logger.exception("Menu update failed; existing data was preserved")
        return

    logger.info("Extracted %d items from the website", len(foods))
    logger.info("Beginning menu processing")

    try:
        save_to_json("data/menu.json", foods)
        save_to_csv("data/menu.csv", foods)
        logger.info("Saved menu data to data/menu.json and data/menu.csv")
    except Exception:
        logger.exception("Could not save menu output; existing files were preserved where possible")
        return

    counts = Counter(food.category for food in foods)

    logger.info("Total items extracted: %d", len(foods))
    logger.info("Unique categories: %d", len(counts))
    for category, count in sorted(counts.items()):
        logger.info("Category %s: %d items", category, count)

    logger.info("First item: %s", foods[0].id if foods else "No items found")
    logger.info("Scraping activity completed successfully")


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Keep the menu data up to date.")
    parser.add_argument(
        "--once",
        action="store_true",
        help="run one scrape and exit instead of running the weekly scheduler",
    )
    args = parser.parse_args(argv)

    if args.once:
        run_scrape()
        return

    logger.info("Automatic weekly scraping is enabled")
    try:
        run_weekly_scheduler(run_scrape)
    except KeyboardInterrupt:
        logger.info("Received shutdown request")


if __name__ == "__main__":
    main()
