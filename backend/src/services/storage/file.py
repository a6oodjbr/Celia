"""File exports for generated menu data."""

import json
import logging
import os
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)


def _prepare_output_path(path: str | Path) -> Path:
    output_path = Path(path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    return output_path


def _atomic_replace(output_path: Path, writer: Any, *, encoding: str = "utf-8") -> None:
    temporary_path = output_path.with_suffix(output_path.suffix + ".tmp")
    try:
        with temporary_path.open("w", encoding=encoding, newline="") as file:
            writer(file)
        os.replace(temporary_path, output_path)
        logger.info("Output file saved successfully: %s", output_path)
    except Exception:
        logger.exception("Could not replace output file %s", output_path)
        temporary_path.unlink(missing_ok=True)
        raise


def save_to_json(path: str | Path, data: Any) -> None:
    """Save data to JSON without replacing an existing file until complete."""
    output_path = _prepare_output_path(path)
    _atomic_replace(
        output_path,
        lambda file: json.dump(
            data, file, default=_serialize, ensure_ascii=False, indent=2
        ),
    )


def _serialize(value: Any) -> Any:
    to_dict = getattr(value, "to_dict", None)
    if callable(to_dict):
        return to_dict()
    raise TypeError(f"Object of type {type(value).__name__} is not serializable")
