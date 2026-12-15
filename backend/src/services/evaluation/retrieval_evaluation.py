"""Evaluation helpers for menu retrieval and reranking experiments."""

from __future__ import annotations

from collections import defaultdict
from math import log2
from time import perf_counter
from typing import Any, Callable

from src.services.supabase.retrieval import retrieve_menu


def _mrr_at_k(retrieved: list[str], relevant_ids: set[str], k: int) -> float:
    """Return reciprocal rank of the first relevant result within ``k``."""
    for rank, item_id in enumerate(retrieved[:k], start=1):
        if item_id in relevant_ids:
            return 1.0 / rank
    return 0.0


def _average_precision_at_k(
    retrieved: list[str], relevant_ids: set[str], k: int
) -> float:
    """Calculate AP@k normalized by ``min(number of relevant items, k)``.

    This is the common AP@k convention: a query can reach 1.0 when all
    relevant items that could fit in the cutoff are retrieved. The benchmark
    judgments remain unchanged; only the metric denominator is made explicit.
    """
    denominator = min(len(relevant_ids), k)
    if denominator <= 0:
        return 0.0

    hits = 0
    precision_sum = 0.0
    for rank, item_id in enumerate(retrieved[:k], start=1):
        if item_id in relevant_ids:
            hits += 1
            precision_sum += hits / rank
    return precision_sum / denominator


def _ndcg_at_k(retrieved: list[str], relevant_ids: set[str], k: int) -> float:
    """Calculate binary NDCG@k."""
    if not relevant_ids:
        return 0.0

    def discounted_gain(gains: list[int]) -> float:
        return sum(gain / log2(rank + 2) for rank, gain in enumerate(gains))

    actual_gains = [int(item_id in relevant_ids) for item_id in retrieved[:k]]
    ideal_gains = [1] * min(len(relevant_ids), k)
    ideal_dcg = discounted_gain(ideal_gains)
    return discounted_gain(actual_gains) / ideal_dcg if ideal_dcg else 0.0


def _unique_ids(retrieved: list[str]) -> list[str]:
    return list(dict.fromkeys(retrieved))


def _is_negative_query(query: dict[str, Any]) -> bool:
    return bool(query.get("negative", False)) or (
        not query.get("relevant")
        and "negative" in query.get("test_type", "").lower()
    )


def calculate_query_metrics(
    query: dict[str, Any], retrieved: list[str]
) -> dict[str, float]:
    """Calculate positive-query ranking metrics at the query's actual cutoff."""
    k = int(query["k"])
    relevant_ids = {item["id"] for item in query["relevant"]}
    top_k = _unique_ids(retrieved)[:k]
    relevant_count = len(relevant_ids)
    hits = sum(item_id in relevant_ids for item_id in top_k)
    precision_at_k = hits / k if k > 0 else 0.0
    recall_at_k = hits / len(relevant_ids) if relevant_ids else 0.0
    f1_at_k = (
        2 * precision_at_k * recall_at_k / (precision_at_k + recall_at_k)
        if precision_at_k + recall_at_k
        else 0.0
    )
    # Secondary @R diagnostics. R is the number of judged relevant items;
    # retrieval is not expanded beyond the benchmark cutoff to calculate it.
    top_r = top_k[:relevant_count]
    hits_at_r = sum(item_id in relevant_ids for item_id in top_r)
    precision_at_r = hits_at_r / relevant_count if relevant_count else 0.0
    recall_at_r = precision_at_r
    f1_at_r = precision_at_r
    return {
        "NDCG@K": _ndcg_at_k(top_k, relevant_ids, k),
        "MAP@K": _average_precision_at_k(top_k, relevant_ids, k),
        "MRR@K": _mrr_at_k(top_k, relevant_ids, k),
        "Precision@K": precision_at_k,
        "Recall@K": recall_at_k,
        "F1@K": f1_at_k,
        "Precision@R": precision_at_r,
        "Recall@R": recall_at_r,
        "F1@R": f1_at_r,
    }


def _empty_metrics() -> dict[str, float]:
    return {
        "NDCG@K": 0.0,
        "MAP@K": 0.0,
        "MRR@K": 0.0,
        "Precision@K": 0.0,
        "Recall@K": 0.0,
        "F1@K": 0.0,
        "Precision@R": 0.0,
        "Recall@R": 0.0,
        "F1@R": 0.0,
    }


def evaluate_dataset(
    dataset: dict[str, Any],
    *,
    candidate_count: int | None = None,
    reranker: str = "enhanced",
    retrieve: Callable[..., dict[str, Any]] = retrieve_menu,
) -> tuple[dict[str, float], dict[str, Any]]:
    """Evaluate positives separately from negative-query accuracy.

    Retrieval is always called with the benchmark's ``k``. Candidate-pool
    diagnostics are collected from the optional wider pool returned by the
    retriever and never affect the production result cutoff.
    """
    positive_metrics: list[dict[str, float]] = []
    by_type: dict[str, list[dict[str, float]]] = defaultdict(list)
    query_details: list[dict[str, Any]] = []
    candidate_recall_values: list[float] = []
    latency_values: list[float] = []
    missing_query_count = 0
    fallback_query_count = 0
    fallback_success_count = 0
    filter_compliant_count = 0
    filter_checked_count = 0
    retrieved_relevant_count = 0
    judged_relevant_count = 0
    negative_query_count = 0
    correct_empty_result_count = 0

    for query in dataset["queries"]:
        expected_ids = {item["id"] for item in query["relevant"]}
        is_negative = _is_negative_query(query)
        started = perf_counter()
        response = retrieve(
            query=query["query"],
            filters=query.get("filters", {}),
            k=int(query["k"]),
            candidate_count=candidate_count,
            diagnostics=True,
            reranker=reranker,
        )
        latency_values.append((perf_counter() - started) * 1000)
        retrieved = [
            str(item["id"])
            for item in response.get("results", [])
            if item.get("id") is not None
        ]
        diagnostics = response.get("diagnostics", {})
        initial_ids = [str(item_id) for item_id in diagnostics.get(
            "initial_candidate_ids", []
        )]
        final_ids = _unique_ids(retrieved)
        initial_set = set(initial_ids)
        final_top_k = final_ids[: int(query["k"])]
        candidate_recall = (
            len(expected_ids & initial_set) / len(expected_ids)
            if expected_ids
            else None
        )
        if candidate_recall is not None:
            candidate_recall_values.append(candidate_recall)

        missing_initial = sorted(expected_ids - initial_set)
        missing_final = sorted((expected_ids & initial_set) - set(final_top_k))
        metrics = _empty_metrics() if is_negative else calculate_query_metrics(
            query, retrieved
        )
        if not is_negative:
            positive_metrics.append(metrics)
            by_type[query.get("test_type", "unknown")].append(metrics)

        filter_compliant = bool(
            response.get("filter_compliant", not query.get("filters"))
        )
        has_results = bool(retrieved)
        if has_results:
            filter_checked_count += 1
            filter_compliant_count += int(filter_compliant)

        query_details.append({
            "query_id": query.get("query_id"),
            "test_type": query.get("test_type", "unknown"),
            "retrieved": retrieved,
            "missing_relevant": sorted(expected_ids - set(retrieved)),
            "status": response.get("status"),
            "fallback_used": bool(response.get("fallback_used")),
            "filter_compliant": filter_compliant,
            "metrics": metrics,
            "negative_query": is_negative,
            "correct_empty_result": is_negative and not has_results,
            "candidate_diagnostics": {
                "candidate_count": len(initial_ids),
                "candidate_recall": candidate_recall,
                "initial_candidate_ids": initial_ids,
                "missing_relevant_from_candidates": missing_initial,
                "final_top_k_ids": final_top_k,
                "relevant_candidates_missing_from_final_top_k": missing_final,
            },
            "latency_ms": latency_values[-1],
        })

        if expected_ids - set(retrieved):
            missing_query_count += 1
        if response.get("fallback_used"):
            fallback_query_count += 1
            if expected_ids & set(retrieved):
                fallback_success_count += 1
        retrieved_relevant_count += len(expected_ids & set(retrieved))
        judged_relevant_count += len(expected_ids)
        if is_negative:
            negative_query_count += 1
            correct_empty_result_count += int(not has_results)

    metric_names = list(positive_metrics[0]) if positive_metrics else list(_empty_metrics())
    overall = {
        name: sum(metrics[name] for metrics in positive_metrics) / len(positive_metrics)
        for name in metric_names
    } if positive_metrics else _empty_metrics()
    grouped = {
        test_type: {
            name: sum(metrics[name] for metrics in values) / len(values)
            for name in metric_names
        }
        for test_type, values in sorted(by_type.items())
    }
    return overall, {
        "query_count": len(dataset["queries"]),
        "positive_query_count": len(positive_metrics),
        "negative_query_count": negative_query_count,
        "by_type": grouped,
        "missing_query_count": missing_query_count,
        "fallback_query_count": fallback_query_count,
        "fallback_success_rate": (
            fallback_success_count / fallback_query_count
            if fallback_query_count else 0.0
        ),
        # No-result responses are not filter violations. Compliance is
        # therefore measured only where the retriever returned an item.
        "filter_compliance_rate": (
            filter_compliant_count / filter_checked_count
            if filter_checked_count else None
        ),
        "filter_checked_query_count": filter_checked_count,
        "retrieval_coverage_micro": (
            retrieved_relevant_count / judged_relevant_count
            if judged_relevant_count else 0.0
        ),
        "candidate_recall_macro": (
            sum(candidate_recall_values) / len(candidate_recall_values)
            if candidate_recall_values else 0.0
        ),
        "latency_ms_mean": (
            sum(latency_values) / len(latency_values) if latency_values else 0.0
        ),
        "negative_query_accuracy": (
            correct_empty_result_count / negative_query_count
            if negative_query_count else None
        ),
        "queries": query_details,
    }


def evaluate_candidate_counts(
    dataset: dict[str, Any],
    candidate_counts: tuple[int, ...] = (20, 30, 50, 75, 100),
    *,
    retrieve: Callable[..., dict[str, Any]] = retrieve_menu,
) -> dict[int, dict[str, Any]]:
    """Run candidate-pool experiments without changing benchmark judgments."""
    results: dict[int, dict[str, Any]] = {}
    for count in candidate_counts:
        metrics, details = evaluate_dataset(
            dataset, candidate_count=count, retrieve=retrieve
        )
        results[count] = {
            **metrics,
            "candidate_recall_macro": details["candidate_recall_macro"],
            "latency_ms_mean": details["latency_ms_mean"],
        }
    return results
