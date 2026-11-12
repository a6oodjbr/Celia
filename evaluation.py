"""Run retrieval evaluation and save the metrics as JSON."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from src.services.retrieval_evaluation import evaluate_dataset


ROOT_DIR = Path(__file__).resolve().parent
DATASET_PATHS = (
    ROOT_DIR / "data/retrieval_evaluation/benchmarks/benchmark_top5.json",
    ROOT_DIR / "data/retrieval_evaluation/benchmarks/benchmark_top10.json",
)
RESULTS_DIR = ROOT_DIR / "data/retrieval_evaluation/results"


def load_dataset(path: Path) -> dict[str, Any]:
    # ``utf-8-sig`` accepts normal UTF-8 as well as files saved with a BOM
    # by Windows/PowerShell editors.
    with path.open(encoding="utf-8-sig") as file:
        return json.load(file)


def print_metrics(
    dataset_name: str, overall: dict[str, float], details: dict[str, Any]
) -> None:
    print(f"\n{dataset_name} ({details['query_count']} queries)")
    print("-" * 72)
    print(f"{'Scope':<14} " + " ".join(f"{name:>13}" for name in overall))
    print(f"{'overall':<14} " + " ".join(f"{value:13.4f}" for value in overall.values()))
    for test_type, metrics in details["by_type"].items():
        print(f"{test_type:<14} " + " ".join(f"{value:13.4f}" for value in metrics.values()))
    print(f"Queries with missing expected items: {details['missing_query_count']}")


def main() -> None:
    print("Retrieval evaluation using retrieve_menu")

    for dataset_path in DATASET_PATHS:
        dataset = load_dataset(dataset_path)
        overall, details = evaluate_dataset(dataset)
        output: dict[str, Any] = {
            "benchmark": dataset_path.name,
            "description": dataset.get("description"),
            "metrics": overall,
            "details": details,
        }
        print_metrics(dataset_path.name, overall, details)
        result_path = RESULTS_DIR / f"evaluation_results_{dataset_path.stem}.json"
        with result_path.open("w", encoding="utf-8") as file:
            json.dump(output, file, indent=2)
            file.write("\n")
        print(f"Saved results to {result_path}")


if __name__ == "__main__":
    main()
