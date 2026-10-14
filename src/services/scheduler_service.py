"""Scheduling helpers for recurring application jobs."""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import timedelta
from threading import Event
from time import monotonic

logger = logging.getLogger(__name__)

WEEKLY_INTERVAL = timedelta(days=7)


def run_weekly_scheduler(
    job: Callable[[], object],
    *,
    interval: timedelta = WEEKLY_INTERVAL,
    stop_event: Event | None = None,
) -> None:
    """Run ``job`` immediately and then once after every ``interval``."""
    if interval <= timedelta(0):
        raise ValueError("The scheduler interval must be greater than zero.")

    shutdown = stop_event or Event()
    logger.info("Weekly scheduler started; interval: %s", interval)

    while not shutdown.is_set():
        try:
            job()
        except Exception:
            logger.exception("Scheduled job failed; it will be retried next week")

        logger.info("Next scrape scheduled in %s", interval)

        # Check in short increments so Ctrl+C is handled promptly on Windows.
        deadline = monotonic() + interval.total_seconds()
        while True:
            remaining = deadline - monotonic()
            if remaining <= 0:
                break
            if shutdown.wait(min(remaining, 0.25)):
                logger.info("Shutdown requested while waiting for the next scrape")
                return

    logger.info("Weekly scheduler stopped")
