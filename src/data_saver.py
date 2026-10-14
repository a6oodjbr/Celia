import csv
import json
from pathlib import Path
from typing import Any
from collections.abc import Iterable, Mapping


def _prepare_output_path(path: str | Path) -> Path:
    output_path = Path(path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    return output_path


def save_to_json(path: str | Path, data: Any) -> None:
    """Save data to a UTF-8 JSON file at the provided path."""
    output_path = _prepare_output_path(path)
    with output_path.open("w", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=False, indent=2)


def save_to_csv(path: str | Path, data: Iterable[Mapping[str, Any]]) -> None:
    """Save mappings to a UTF-8 CSV file at the provided path."""
    rows = list(data)
    output_path = _prepare_output_path(path)

    if not rows:
        output_path.write_text("", encoding="utf-8-sig")
        return

    fields = list(dict.fromkeys(key for row in rows for key in row))
    with output_path.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=fields)
        writer.writeheader()

        for row in rows:
            csv_row = dict(row)
            if isinstance(csv_row.get("tags"), list):
                csv_row["tags"] = ", ".join(csv_row["tags"])
            writer.writerow(csv_row)
