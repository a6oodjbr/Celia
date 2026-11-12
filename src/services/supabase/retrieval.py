"""Semantic menu retrieval backed by Supabase."""

import re
from typing import TypedDict

from src.config.settings import settings
from src.services.supabase.client import create_supabase_client
from src.services.supabase.embeddings import embed_query


class MenuRetrievalResult(TypedDict):
    results: list[dict[str, object]]
    matched_query: bool
    matched_filters: bool
    filter_compliant: bool
    fallback_used: bool
    status: str


_FILTER_KEYS = {
    "category",
    "price",
    "min_price",
    "max_price",
    "min_calories",
    "max_calories",
    "popular",
    "price_estimation_method",
    "tags",
}
_EXACT_PRICE_RELAXATION_THRESHOLD = 1.0
_SEARCH_OVERFETCH_MULTIPLIER = 3
_SEARCH_OVERFETCH_LIMIT = 50
_TOKEN_PATTERN = re.compile(r"[a-z0-9]+")
_NEGATION_WORDS = {"no", "not", "nothing", "without", "excluding", "exclude"}
_STOP_WORDS = {
    "a", "an", "and", "as", "at", "can", "for", "from", "i", "in", "me",
    "of", "on", "or", "something", "that", "the", "to", "want", "with",
}


def _validate_query(query: str) -> str:
    if not isinstance(query, str) or not query.strip():
        raise ValueError("The search query must not be empty.")
    return query.strip()


def _validate_filters(
    filters: dict[str, object],
) -> dict[str, object]:
    if not isinstance(filters, dict):
        raise TypeError("Filters must be a dictionary.")

    unknown_keys = set(filters) - _FILTER_KEYS
    if unknown_keys:
        raise ValueError(f"Unsupported menu filters: {', '.join(sorted(unknown_keys))}.")

    min_price = filters.get("min_price")
    max_price = filters.get("max_price")
    min_calories = filters.get("min_calories")
    max_calories = filters.get("max_calories")
    exact_price = filters.get("price")
    if exact_price is not None and (min_price is not None or max_price is not None):
        raise ValueError("The exact price filter cannot be combined with a price range.")
    if exact_price is not None:
        min_price = exact_price
        max_price = exact_price
    for name, value in (
        ("price", exact_price),
        ("min_price", min_price),
        ("max_price", max_price),
        ("min_calories", min_calories),
        ("max_calories", max_calories),
    ):
        if value is not None and (
            isinstance(value, bool) or not isinstance(value, (int, float))
        ):
            raise TypeError(f"The {name} filter must be a number.")
    if exact_price is not None and exact_price < 0:
        raise ValueError("The exact price must not be negative.")
    if min_price is not None and max_price is not None and min_price > max_price:
        raise ValueError("Minimum price must not exceed maximum price.")
    if (
        min_calories is not None
        and max_calories is not None
        and min_calories > max_calories
    ):
        raise ValueError("Minimum calories must not exceed maximum calories.")
    if min_price is not None and min_price < 0:
        raise ValueError("Minimum price must not be negative.")
    if min_calories is not None and min_calories < 0:
        raise ValueError("Minimum calories must not be negative.")

    tags = filters.get("tags")
    if tags is not None and (
        not isinstance(tags, list)
        or not all(isinstance(tag, str) and tag.strip() for tag in tags)
    ):
        raise ValueError("The tags filter must be a list of non-empty strings.")

    normalized = {
        "filter_category": (
            filters["category"].strip() if filters.get("category") else None
        ),
        "filter_min_price": min_price,
        "filter_max_price": max_price,
        "filter_min_calories": min_calories,
        "filter_max_calories": max_calories,
        "filter_popular": filters.get("popular"),
        "filter_price_estimation_method": (
            filters["price_estimation_method"].strip()
            if filters.get("price_estimation_method")
            else None
        ),
        "filter_tags": [tag.strip() for tag in tags] if tags else None,
    }
    return normalized


def _search_tokens(value: object) -> set[str]:
    return set(_TOKEN_PATTERN.findall(str(value).lower()))


def _query_terms(query: str) -> tuple[set[str], set[str]]:
    """Return useful positive and explicitly negated query terms.

    The old reranker treated every word equally.  That made queries such as
    ``not a sandwich`` reward sandwiches because ``sandwich`` was a lexical
    hit.  This deliberately small parser is safer than attempting general
    natural-language parsing, while handling the negation patterns used by
    menu search.
    """
    tokens = _search_tokens(query)
    positive = tokens - _STOP_WORDS - _NEGATION_WORDS
    negated: set[str] = set()
    query_tokens = list(_TOKEN_PATTERN.findall(query.lower()))
    for index, token in enumerate(query_tokens):
        if token not in _NEGATION_WORDS:
            continue
        for following in query_tokens[index + 1 : index + 4]:
            if following in {"and", "or", "but"}:
                break
            if following not in _STOP_WORDS and following not in _NEGATION_WORDS:
                negated.add(following)
    return positive, negated


def _rerank_results(
    query: str, results: list[dict[str, object]], match_count: int
) -> list[dict[str, object]]:
    """Blend vector similarity with weighted, negation-aware lexical matches."""
    query_tokens, negated_tokens = _query_terms(query)
    if not query_tokens:
        return results[:match_count]

    def score(item: dict[str, object]) -> tuple[float, float]:
        name_tokens = _search_tokens(item.get("name", ""))
        category_tokens = _search_tokens(item.get("category", ""))
        metadata_tokens = _search_tokens(
            " ".join(str(item.get(field, "")) for field in ("description", "ingredients", "tags"))
        )
        searchable_tokens = name_tokens | category_tokens | metadata_tokens
        coverage = len(query_tokens & searchable_tokens) / len(query_tokens)
        name_coverage = len(query_tokens & name_tokens) / len(query_tokens)
        negated_overlap = len(negated_tokens & searchable_tokens)
        similarity = float(item.get("similarity", 0) or 0)
        # Similarity remains the primary signal.  Lexical evidence resolves
        # close vector scores, while explicit negative terms receive a strong
        # penalty so they cannot accidentally boost an item.
        blended = (
            similarity
            + coverage * 0.045
            + name_coverage * 0.035
            - negated_overlap * 0.12
        )
        return blended, similarity

    return sorted(results, key=score, reverse=True)[:match_count]


def _price_relaxation_params(
    normalized_filters: dict[str, object]
) -> list[dict[str, object]]:
    """Build one symmetric price interval without relaxing other filters."""
    minimum = normalized_filters.get("filter_min_price")
    maximum = normalized_filters.get("filter_max_price")
    if minimum is None or maximum is None or minimum != maximum:
        return []

    threshold = _EXACT_PRICE_RELAXATION_THRESHOLD
    return [{
        **normalized_filters,
        "filter_min_price": max(0, float(minimum) - threshold),
        "filter_max_price": float(maximum) + threshold,
    }]


def retrieve_menu(
    query: str,
    filters: dict[str, object],
    k: int | None = None,
) -> MenuRetrievalResult:
    """Retrieve up to ``k`` items with metadata filtering and ranked fallback.

    An exact ``price`` filter is tried first; when it has no matches, the
    search retries within a symmetric price interval while keeping all other
    filters unchanged.
    """
    query = _validate_query(query)
    normalized_filters = _validate_filters(filters)
    match_count = settings.search_default_limit if k is None else k
    if isinstance(match_count, bool) or not isinstance(match_count, int):
        raise TypeError("Search limit must be an integer.")
    if match_count <= 0:
        raise ValueError("Search limit must be greater than zero.")
    threshold = settings.search_default_threshold
    if not 0 <= threshold <= 1:
        raise ValueError("Search threshold must be between zero and one.")

    rpc = create_supabase_client().rpc
    candidate_count = min(
        max(match_count * _SEARCH_OVERFETCH_MULTIPLIER, match_count),
        _SEARCH_OVERFETCH_LIMIT,
    )
    common_params = {
        "query_embedding": embed_query(query),
        "match_threshold": threshold,
        "match_count": candidate_count,
        **normalized_filters,
    }
    filtered_results = rpc("match_menu_items", common_params).execute().data or []
    has_filters = any(value is not None for value in normalized_filters.values())
    if filtered_results:
        filtered_results = _rerank_results(query, filtered_results, match_count)
        return {
            "results": filtered_results,
            "matched_query": bool(filtered_results),
            "matched_filters": bool(filtered_results) if has_filters else True,
            "filter_compliant": True,
            "fallback_used": False,
            "status": (
                "matched_query_and_filters"
                if filtered_results
                else "no_semantic_match"
            ),
        }

    for relaxed_filters in _price_relaxation_params(normalized_filters):
        relaxed_results = (
            rpc(
                "match_menu_items",
                {
                    "query_embedding": common_params["query_embedding"],
                    "match_threshold": threshold,
                    "match_count": candidate_count,
                    **relaxed_filters,
                },
            ).execute().data
            or []
        )
        if relaxed_results:
            relaxed_results = _rerank_results(query, relaxed_results, match_count)
            return {
                "results": relaxed_results,
                "matched_query": True,
                "matched_filters": False,
                "filter_compliant": False,
                "fallback_used": True,
                "status": "price_interval_fallback",
            }

    if not has_filters:
        return {
            "results": [],
            "matched_query": False,
            "matched_filters": True,
            "filter_compliant": True,
            "fallback_used": False,
            "status": "no_semantic_match",
        }

    semantic_fallback_params = {
        "query_embedding": common_params["query_embedding"],
        "match_threshold": threshold,
        "match_count": candidate_count,
    }
    semantic_fallback_results = (
        rpc("match_menu_items", semantic_fallback_params).execute().data or []
    )
    semantic_fallback_results = _rerank_results(
        query, semantic_fallback_results, match_count
    )
    return {
        "results": semantic_fallback_results,
        "matched_query": bool(semantic_fallback_results),
        "matched_filters": False,
        "filter_compliant": False,
        "fallback_used": True,
        "status": (
            "semantic_fallback"
            if semantic_fallback_results
            else "no_semantic_match"
        ),
    }
