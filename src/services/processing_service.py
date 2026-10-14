import logging

from src.dtos.food import FoodDTO

logger = logging.getLogger(__name__)


def process_foods(foods: list[FoodDTO]) -> list[FoodDTO]:
    """Return already-typed food DTOs from the scraper."""
    logger.info("Processing %d food items", len(foods))
    return foods
