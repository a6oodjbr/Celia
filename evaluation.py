"""Run retrieval evaluation and save the metrics as JSON."""

from __future__ import annotations

import json
import argparse
from pathlib import Path
from typing import Any

from src.services.retrieval_evaluation import evaluate_candidate_counts, evaluate_dataset


ROOT_DIR = Path(__file__).resolve().parent
BENCHMARKS_DIR = ROOT_DIR / "data/retrieval_evaluation/benchmarks"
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
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--candidate-experiment",
        action="store_true",
        help="Evaluate candidate pools of 20, 30, 50, 75, and 100.",
    )
    args = parser.parse_args()
    print("Retrieval evaluation using retrieve_menu")

    # Pick up newly added benchmark files automatically, so the same
    # evaluation command can be reused as the benchmark set grows.
    dataset_paths = sorted(BENCHMARKS_DIR.glob("benchmark_*.json"))
    if not dataset_paths:
        raise FileNotFoundError(f"No benchmark files found in {BENCHMARKS_DIR}")
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)

    for dataset_path in dataset_paths:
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
        if args.candidate_experiment:
            experiment = evaluate_candidate_counts(dataset)
            experiment_path = RESULTS_DIR / (
                f"evaluation_results_{dataset_path.stem}_candidates.json"
            )
            with experiment_path.open("w", encoding="utf-8") as file:
                json.dump(experiment, file, indent=2)
                file.write("\n")
            print(f"Saved candidate experiment to {experiment_path}")


if __name__ == "__main__":
    main()
