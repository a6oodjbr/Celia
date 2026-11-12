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
    retrieved: list[str], relevant_ids: set[str], k: int
) -> float:
    """Calculate binary NDCG@k without treating missing items as retrieved."""
    if not retrieved or not relevant_ids:
        return 0.0

    def discounted_gain(gains: list[int]) -> float:
        return sum(gain / log2(rank + 2) for rank, gain in enumerate(gains))

    actual_gains = [int(item_id in relevant_ids) for item_id in retrieved[:k]]
    ideal_gains = [1] * min(len(relevant_ids), k)
    ideal_dcg = discounted_gain(ideal_gains)
    return discounted_gain(actual_gains) / ideal_dcg if ideal_dcg else 0.0


def calculate_query_metrics(
    query: dict[str, Any], retrieved: list[str]
) -> dict[str, float]:
    """Calculate one query's ranking metrics."""
    k = int(query["k"])
    relevant_ids = {item["id"] for item in query["relevant"]}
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
        "NDCG@k": _ndcg_at_k(top_k, relevant_ids, k),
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
    missing_query_count = 0
    fallback_query_count = 0
    fallback_success_count = 0
    filter_compliant_query_count = 0
    query_details: list[dict[str, Any]] = []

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
        expected_ids = {item["id"] for item in query["relevant"]}
        metrics = calculate_query_metrics(query, retrieved)
        metric_values.append(metrics)
        by_type[query.get("test_type", "unknown")].append(metrics)
        query_details.append(
            {
                "query_id": query.get("query_id"),
                "test_type": query.get("test_type", "unknown"),
                "retrieved": retrieved,
                "missing_relevant": sorted(expected_ids - set(retrieved)),
                "status": response.get("status"),
                "fallback_used": bool(response.get("fallback_used")),
                "filter_compliant": bool(
                    response.get("filter_compliant", not query.get("filters"))
                ),
                "metrics": metrics,
            }
        )

        missing = expected_ids - set(retrieved)
        if missing:
            missing_query_count += 1
        if response.get("fallback_used"):
            fallback_query_count += 1
            if expected_ids & set(retrieved):
                fallback_success_count += 1
        if response.get("filter_compliant", not query.get("filters")):
            filter_compliant_query_count += 1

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
        "missing_query_count": missing_query_count,
        "fallback_query_count": fallback_query_count,
        "fallback_success_rate": (
            fallback_success_count / fallback_query_count
            if fallback_query_count
            else 0.0
        ),
        "filter_compliance_rate": (
            filter_compliant_query_count / len(metric_values)
            if metric_values
            else 0.0
        ),
        "queries": query_details,
    }
