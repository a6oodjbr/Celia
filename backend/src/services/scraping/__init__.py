"""Services for collecting and normalizing menu data."""

from src.services.scraping.processing import process_foods
from src.services.scraping.scraper import scrape_foods

__all__ = ["process_foods", "scrape_foods"]
