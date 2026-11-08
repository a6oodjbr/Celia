"""Service logic for evaluating menu retrieval."""

from __future__ import annotations

from collections import defaultdict
from math import log2
from typing import Any

from src.services.supabase.retrieval import retrieve_menu


def _mrr(retrieved: list[str], relevant_ids: set[str]) -> float:
    for rank, item_id in enumerate(retrieved, start=1):
        if item_id in relevant_ids:
            return 1.0 / rank
    return 0.0


def _average_precision_at_k(
    retrieved: list[str], relevant_ids: set[str], k: int
) -> float:
    """Calculate AP@k using all judged relevant items as the denominator."""
    if not relevant_ids:
        return 0.0

    hits = 0
    precision_sum = 0.0
    for rank, item_id in enumerate(retrieved[:k], start=1):
        if item_id in relevant_ids:
            hits += 1
            precision_sum += hits / rank

    return precision_sum / len(relevant_ids)


def _ndcg_at_k(
    retrieved: list[str], relevance: dict[str, int], k: int
) -> float:
    """Calculate graded NDCG@k without treating missing items as retrieved."""
    if not retrieved or not relevance:
        return 0.0

    def discounted_gain(gains: list[int]) -> float:
        return sum(gain / log2(rank + 2) for rank, gain in enumerate(gains))

    actual_gains = [relevance.get(item_id, 0) for item_id in retrieved[:k]]
    ideal_gains = sorted(relevance.values(), reverse=True)[:k]
    ideal_dcg = discounted_gain(ideal_gains)
    return discounted_gain(actual_gains) / ideal_dcg if ideal_dcg else 0.0


def calculate_query_metrics(
    query: dict[str, Any], retrieved: list[str]
) -> dict[str, float]:
    """Calculate one query's ranking metrics."""
    k = int(query["k"])
    relevance = {
        item["id"]: int(item.get("relevance", 1)) for item in query["relevant"]
    }
    relevant_ids = set(relevance)
    top_k = list(dict.fromkeys(retrieved))[:k]

    if not top_k:
        return {
            "NDCG@k": 0.0,
            "MAP@k": 0.0,
            "MRR": 0.0,
            "Precision@k": 0.0,
            "Recall@k": 0.0,
            "F1@k": 0.0,
        }

    hits = sum(item_id in relevant_ids for item_id in top_k)
    precision_at_k = hits / len(top_k) if top_k else 0.0
    recall_at_k = hits / len(relevant_ids) if relevant_ids else 0.0
    f1_at_k = (
        2 * precision_at_k * recall_at_k / (precision_at_k + recall_at_k)
        if precision_at_k + recall_at_k
        else 0.0
    )

    return {
        "NDCG@k": _ndcg_at_k(top_k, relevance, k),
        "MAP@k": _average_precision_at_k(top_k, relevant_ids, k),
        "MRR": _mrr(top_k, relevant_ids),
        "Precision@k": precision_at_k,
        "Recall@k": recall_at_k,
        "F1@k": f1_at_k,
    }


def evaluate_dataset(dataset: dict[str, Any]) -> tuple[dict[str, float], dict[str, Any]]:
    """Evaluate one loaded benchmark dataset using ``retrieve_menu``."""
    metric_values: list[dict[str, float]] = []
    by_type: dict[str, list[dict[str, float]]] = defaultdict(list)
    missing_items: list[str] = []
    query_results: list[dict[str, Any]] = []

    for query in dataset["queries"]:
        response = retrieve_menu(
            query=query["query"],
            filters=query.get("filters", {}),
            k=int(query["k"]),
        )
        retrieved = [
            str(item["id"])
            for item in response.get("results", [])
            if item.get("id") is not None
        ]
        metrics = calculate_query_metrics(query, retrieved)
        metric_values.append(metrics)
        by_type[query.get("test_type", "unknown")].append(metrics)

        expected_ids = {item["id"] for item in query["relevant"]}
        missing = expected_ids - set(retrieved)
        unexpected = set(retrieved[: int(query["k"])]) - expected_ids
        query_results.append(
            {
                "query_id": query["query_id"],
                "retrieved": retrieved,
                "missing": sorted(missing),
                "unexpected": sorted(unexpected),
                "metrics": metrics,
                "status": response.get("status"),
                "fallback_used": response.get("fallback_used", False),
            }
        )
        if missing:
            missing_items.append(
                f"{query['query_id']}: missing {', '.join(sorted(missing))}"
            )

    metric_names = list(metric_values[0]) if metric_values else []
    overall = {
        name: sum(metrics[name] for metrics in metric_values) / len(metric_values)
        for name in metric_names
    }
    grouped = {
        test_type: {
            name: sum(metrics[name] for metrics in values) / len(values)
            for name in metric_names
        }
        for test_type, values in sorted(by_type.items())
    }
    return overall, {
        "query_count": len(metric_values),
        "by_type": grouped,
        "missing_items": missing_items,
        "query_results": query_results,
    }
