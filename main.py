import logging
from collections import Counter

from src.services.data_saver_service import save_to_csv, save_to_json
from src.services.logging_service import configure_scraping_logging
from src.services.scraper_service import scrape_foods

logger = logging.getLogger(__name__)


def main() -> None:
    log_folder = configure_scraping_logging()
    logger.info("Started scraping activity; log folder: %s", log_folder)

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

if __name__ == "__main__":
    main()
