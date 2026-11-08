"""Semantic menu retrieval backed by Supabase."""

from typing import TypedDict

from src.config.settings import settings
from src.services.supabase.client import create_supabase_client
from src.services.supabase.embeddings import embed_query


class MenuRetrievalResult(TypedDict):
    results: list[dict[str, object]]
    matched_query: bool
    matched_filters: bool
    fallback_used: bool
    status: str


_FILTER_KEYS = {
    "category",
    "min_price",
    "max_price",
    "min_calories",
    "max_calories",
    "popular",
    "price_estimation_method",
    "tags",
}


def _validate_query(query: str) -> str:
    if not isinstance(query, str) or not query.strip():
        raise ValueError("The search query must not be empty.")
    return query.strip()


def _validate_filters(filters: dict[str, object]) -> dict[str, object]:
    if not isinstance(filters, dict):
        raise TypeError("Filters must be a dictionary.")

    unknown_keys = set(filters) - _FILTER_KEYS
    if unknown_keys:
        raise ValueError(f"Unsupported menu filters: {', '.join(sorted(unknown_keys))}.")

    min_price = filters.get("min_price")
    max_price = filters.get("max_price")
    min_calories = filters.get("min_calories")
    max_calories = filters.get("max_calories")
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

    return {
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


def retrieve_menu(
    query: str,
    filters: dict[str, object],
    k: int | None = None,
) -> MenuRetrievalResult:
    """Retrieve up to ``k`` menu items, applying metadata filters and fallback."""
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
    common_params = {
        "query_embedding": embed_query(query),
        "match_threshold": threshold,
        "match_count": match_count,
        **normalized_filters,
    }
    filtered_results = rpc("match_menu_items", common_params).execute().data or []
    has_filters = any(value is not None for value in normalized_filters.values())
    if filtered_results or not has_filters:
        return {
            "results": filtered_results,
            "matched_query": bool(filtered_results),
            "matched_filters": bool(filtered_results) if has_filters else True,
            "fallback_used": False,
            "status": (
                "matched_query_and_filters"
                if filtered_results
                else "no_semantic_match"
            ),
        }

    semantic_fallback_params = {
        "query_embedding": common_params["query_embedding"],
        "match_threshold": threshold,
        "match_count": match_count,
    }
    semantic_fallback_results = (
        rpc("match_menu_items", semantic_fallback_params).execute().data or []
    )
    return {
        "results": semantic_fallback_results,
        "matched_query": bool(semantic_fallback_results),
        "matched_filters": False,
        "fallback_used": True,
        "status": (
            "semantic_fallback"
            if semantic_fallback_results
            else "no_semantic_match"
        ),
    }
