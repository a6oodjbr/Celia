"""Application logging configuration."""

import logging
from datetime import datetime
from pathlib import Path


class _MaxLevelFilter(logging.Filter):
    """Keep records at or below a maximum level in a handler."""

    def __init__(self, max_level: int) -> None:
        super().__init__()
        self.max_level = max_level

    def filter(self, record: logging.LogRecord) -> bool:
        return record.levelno <= self.max_level


def configure_scraping_logging(logs_path: str | Path = "logs") -> Path:
    """Create a dated run folder with separate normal and error logs."""
    run_folder = Path(logs_path) / datetime.now().strftime("%Y-%m-%d_%H-%M-%S-%f")
    run_folder.mkdir(parents=True, exist_ok=True)
    formatter = logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")

    file_handler = logging.FileHandler(run_folder / "scraping.log", encoding="utf-8")
    file_handler.setLevel(logging.INFO)
    file_handler.addFilter(_MaxLevelFilter(logging.WARNING))
    file_handler.setFormatter(formatter)

    error_handler = logging.FileHandler(run_folder / "errors.log", encoding="utf-8")
    error_handler.setLevel(logging.ERROR)
    error_handler.setFormatter(formatter)

    root_logger = logging.getLogger()
    root_logger.setLevel(logging.INFO)
    root_logger.handlers.clear()
    root_logger.addHandler(file_handler)
    root_logger.addHandler(error_handler)
    logging.getLogger(__name__).info("Logging initialized; run folder: %s", run_folder)
    return run_folder
