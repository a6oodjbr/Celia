"""Application logging configuration and pipeline run persistence."""

import logging
from datetime import datetime, timezone
from pathlib import Path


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


def save_pipeline_run(
    *,
    run_id: str,
    started_at: datetime,
    status: str,
    scraped_items: int,
    processed_items: int,
    rejected_items: int,
    synchronized_items: int,
    category_count: int,
    error: str | None = None,
) -> None:
    """Persist one high-level summary row for a completed pipeline run."""
    try:
        from src.services.supabase.client import (
            create_supabase_client,
            is_supabase_configured,
        )

        if not is_supabase_configured():
            return

        create_supabase_client().table("pipeline_runs").insert(
            {
                "run_id": run_id,
                "started_at": started_at.astimezone(timezone.utc).isoformat(),
                "completed_at": datetime.now(timezone.utc).isoformat(),
                "status": status,
                "scraped_items": scraped_items,
                "processed_items": processed_items,
                "rejected_items": rejected_items,
                "synchronized_items": synchronized_items,
                "category_count": category_count,
                "error": error,
            }
        ).execute()
    except Exception:
        # A reporting failure must not hide the pipeline's original result.
        logging.getLogger(__name__).exception(
            "Failed to persist pipeline run summary for %s", run_id
        )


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

    root_logger = logging.getLogger()
    root_logger.setLevel(logging.INFO)
    root_logger.handlers.clear()
    root_logger.addHandler(file_handler)
    root_logger.addHandler(error_handler)
    logging.getLogger(__name__).info("Logging initialized; run folder: %s", run_folder)
    return run_folder
