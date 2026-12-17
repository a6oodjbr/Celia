"""Evaluation-only extraction of actual Celia agent outputs."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

from src.services.chat import Chatbot


ACTUAL_FIELDS = (
    "actual_intent",
    "actual_order_action",
    "actual_order_changes",
    "actual_referenced_items",
    "actual_metadata_filters",
    "actual_query_focus",
    "actual_answer_points",
    "actual_retrieval",
    "actual_planner_fields",
    "actual_answer",
)


def load_dataset(path: str | Path) -> list[dict[str, Any]]:
    """Load the JSONL benchmark, including files with a UTF-8 BOM."""
    with Path(path).open(encoding="utf-8-sig") as file:
        return [json.loads(line) for line in file if line.strip()]


def collect_case_actuals(
    case: Mapping[str, Any],
    chatbot_factory: Callable[[], Chatbot] | None = None,
) -> dict[str, Any]:
    """Return only the actual values observed while running one case."""
    chatbot = chatbot_factory() if chatbot_factory else Chatbot()
    return chatbot.collect_evaluation_actuals(case)


def collect_dataset_actuals(
    dataset: Sequence[Mapping[str, Any]],
    chatbot_factory: Callable[[], Chatbot] | None = None,
    on_case_complete: Callable[[str, int, int], None] | None = None,
) -> dict[str, dict[str, Any]]:
    """Run every case and return actuals keyed by case id."""
    actuals: dict[str, dict[str, Any]] = {}
    total = len(dataset)
    for index, case in enumerate(dataset, start=1):
        case_id = str(case["id"])
        actuals[case_id] = collect_case_actuals(case, chatbot_factory)
        if on_case_complete:
            on_case_complete(case_id, index, total)
    return actuals


def populate_dataset_actuals(
    dataset: Sequence[Mapping[str, Any]],
    chatbot_factory: Callable[[], Chatbot] | None = None,
    on_case_complete: Callable[[str, int, int], None] | None = None,
) -> list[dict[str, Any]]:
    """Return benchmark records enriched with observed ``actual_*`` fields."""
    actuals = collect_dataset_actuals(dataset, chatbot_factory, on_case_complete)
    return [{**case, **actuals[str(case["id"])]} for case in dataset]
