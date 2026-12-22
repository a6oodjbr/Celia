"""Scrape the restaurant menu and synchronize its search index."""

import argparse
import logging
from collections.abc import Sequence

from src.services.pipeline import run_menu_pipeline
from src.services.supabase import (
    check_supabase_connection,
)

logger = logging.getLogger(__name__)


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Scrape and update menu data.")
    parser.add_argument(
        "--check-supabase",
        action="store_true",
        help="Check Supabase connectivity without reading or writing menu data",
    )
    args = parser.parse_args(argv)

    if args.check_supabase:
        try:
            check_supabase_connection()
        except Exception as exc:
            logger.error("Supabase connection check failed: %s", exc)
            raise SystemExit(1) from exc
        print("Supabase connection successful.")
        return

    run_menu_pipeline()


if __name__ == "__main__":
    main()
