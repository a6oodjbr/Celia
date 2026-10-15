import logging
from datetime import datetime
from pathlib import Path


def configure_scraping_logging(logs_path: str | Path = "logs") -> Path:
    """Create a dated run folder and configure all application logs there.

    Args:
        logs_path (str | Path): The base path for logs. Defaults to "logs".

    Returns:
        Path: The path to the created run folder.
    """
    run_folder = Path(logs_path) / datetime.now().strftime("%Y-%m-%d_%H-%M-%S-%f")
    run_folder.mkdir(parents=True, exist_ok=True)
    log_file = run_folder / "scraping.log"
    error_file = run_folder / "errors.log"

    formatter = logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")
    file_handler = logging.FileHandler(log_file, encoding="utf-8")
    file_handler.setFormatter(formatter)

    error_handler = logging.FileHandler(error_file, encoding="utf-8")
    error_handler.setLevel(logging.ERROR)
    error_handler.setFormatter(formatter)

    root_logger = logging.getLogger()
    root_logger.setLevel(logging.DEBUG)
    root_logger.handlers.clear()
    root_logger.addHandler(file_handler)
    root_logger.addHandler(error_handler)

    logging.getLogger(__name__).info("Logging initialized for scraping run")

    return run_folder
