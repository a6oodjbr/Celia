"""Application logging configuration."""

import logging
from datetime import datetime
from pathlib import Path
from typing import Any


class _MaxLevelFilter(logging.Filter):
    """Keep records at or below a maximum level in a handler."""

    def __init__(self, max_level: int) -> None:
        super().__init__()
        self.max_level = max_level

    def filter(self, record: logging.LogRecord) -> bool:
        return record.levelno <= self.max_level


class _ApplicationLogFilter(logging.Filter):
    """Exclude verbose dependency logs from application log destinations."""

    _APPLICATION_PREFIXES = ("src.", "main", "__main__")

    def filter(self, record: logging.LogRecord) -> bool:
        return record.name.startswith(self._APPLICATION_PREFIXES)


class _SupabaseLogHandler(logging.Handler):
    """Persist important application logs without making logging fatal."""

    def __init__(self, run_id: str) -> None:
        super().__init__(level=logging.INFO)
        self.run_id = run_id
        self._client: Any = None
        self._disabled = False

    def emit(self, record: logging.LogRecord) -> None:
        if self._disabled:
            return

        try:
            from src.services.supabase.client import (
                create_supabase_client,
                is_supabase_configured,
            )

            if not is_supabase_configured():
                return
            if self._client is None:
                self._client = create_supabase_client()

            exception = self.format(record) if record.exc_info else None
            self._client.table("pipeline_logs").insert(
                {
                    "run_id": self.run_id,
                    "level": record.levelname,
                    "logger": record.name,
                    "message": record.getMessage(),
                    "exception": exception,
                }
            ).execute()
        except Exception:
            # Logging must never take down the pipeline. Local handlers still
            # receive the original record and preserve it on disk.
            self._disabled = True


def configure_scraping_logging(logs_path: str | Path = "logs") -> Path:
    """Create a dated run folder with separate normal and error logs."""
    run_folder = Path(logs_path) / datetime.now().strftime("%Y-%m-%d_%H-%M-%S-%f")
    run_folder.mkdir(parents=True, exist_ok=True)
    formatter = logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")

    file_handler = logging.FileHandler(run_folder / "scraping.log", encoding="utf-8")
    file_handler.setLevel(logging.INFO)
    file_handler.addFilter(_ApplicationLogFilter())
    file_handler.addFilter(_MaxLevelFilter(logging.WARNING))
    file_handler.setFormatter(formatter)

    error_handler = logging.FileHandler(run_folder / "errors.log", encoding="utf-8")
    error_handler.setLevel(logging.ERROR)
    error_handler.addFilter(_ApplicationLogFilter())
    error_handler.setFormatter(formatter)

    database_handler = _SupabaseLogHandler(run_folder.name)
    database_handler.addFilter(_ApplicationLogFilter())

    root_logger = logging.getLogger()
    root_logger.setLevel(logging.INFO)
    root_logger.handlers.clear()
    root_logger.addHandler(file_handler)
    root_logger.addHandler(error_handler)
    root_logger.addHandler(database_handler)
    logging.getLogger(__name__).info("Logging initialized; run folder: %s", run_folder)
    return run_folder
