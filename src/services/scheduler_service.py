import logging
from collections.abc import Callable
from datetime import timedelta
from threading import Event

logger = logging.getLogger(__name__)

WEEKLY_INTERVAL = timedelta(days=7)


def run_weekly_scheduler(
    job: Callable[[], object],
    interval: timedelta = WEEKLY_INTERVAL,
    stop_event: Event | None = None,
) -> None:
    """Run the job immediately and then every interval.

    Args:
        job (Callable[[], object]): The job to run.
        interval (timedelta, optional): The interval between runs. Defaults to WEEKLY_INTERVAL.
        stop_event (Event | None, optional): An event to signal stopping the scheduler. Defaults to None.
    """
    if interval <= timedelta(0):
        raise ValueError("Interval must be greater than zero.")

    shutdown = stop_event or Event()
    logger.info("Scheduler started; interval: %s", interval)

    while not shutdown.is_set():
        try:
            job()
        except Exception:
            logger.exception("Scheduled job failed")

        if shutdown.wait(interval.total_seconds()):
            break

    logger.info("Scheduler stopped")
