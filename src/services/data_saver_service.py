import csv
import json
import logging
import os
from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)


def _prepare_output_path(path: str | Path) -> Path:
    """Ensure the output directory exists and return the Path object for the output file.

    Args:
        path (str | Path): The path to the output file.

    Returns:
        Path: A Path object representing the output file path.
    """
    output_path = Path(path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    return output_path


def _atomic_replace(output_path: Path, writer: Any, *, encoding: str = "utf-8") -> None:
    """replace the output file atomically by writing to a temporary file first.
    Args:
        output_path (Path): The path to the output file.
        writer (Any): The function to write the output.
        encoding (str, optional): The encoding to use. Defaults to "utf-8".
    """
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
    """Save data to JSON without replacing an existing file until complete.

    Args:
        path (str | Path): The path to the output file.
        data (Any): The data to save.

    Returns:
        None
    """
    output_path = _prepare_output_path(path)
    logger.info("Saving JSON output to %s", output_path)
    _atomic_replace(
        output_path,
        lambda file: json.dump(
            data, file, default=_serialize, ensure_ascii=False, indent=2
        ),
    )


def save_to_csv(path: str | Path, data: Iterable[Mapping[str, Any]]) -> None:
    """Save mappings to CSV without replacing an existing file until complete.

    Args:
        path (str | Path): The path to the output file.
        data (Iterable[Mapping[str, Any]]): The data to save.
    """
    rows = [_serialize(row) for row in data]
    output_path = _prepare_output_path(path)

    def write_csv(file: Any) -> None:
        if not rows:
            return

        fields = list(dict.fromkeys(key for row in rows for key in row))
        writer = csv.DictWriter(file, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            csv_row = dict(row)
            if isinstance(csv_row.get("tags"), list):
                csv_row["tags"] = ", ".join(csv_row["tags"])
            writer.writerow(csv_row)

    logger.info("Saving CSV output to %s", output_path)
    _atomic_replace(output_path, write_csv, encoding="utf-8-sig")


def _serialize(value: Any) -> Any:
    """
    Serialize a value to a JSON-serializable format.

    Args:
        value (Any): The value to serialize.

    Raises:
        TypeError: If the value is not serializable.

    Returns:
        Any: The serialized value.
    """
    to_dict = getattr(value, "to_dict", None)
    if callable(to_dict):
        return to_dict()
    raise TypeError(f"Object of type {type(value).__name__} is not serializable")
