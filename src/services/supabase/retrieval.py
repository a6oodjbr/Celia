"""Menu retrieval methods backed by Supabase RPC functions."""

from src.services.supabase.client import create_supabase_client
from src.services.supabase.embeddings import embed_query
from src.config.settings import settings


def _validate_limit(limit: int) -> int:
    if limit <= 0:
        raise ValueError("Search limit must be greater than zero.")
    return limit


def _validate_query(query: str) -> str:
    if not query.strip():
        raise ValueError("The search query must not be empty.")
    return query.strip()


def search_menu_items(
    query: str, *, limit: int | None = None, threshold: float | None = None
) -> list[dict[str, object]]:
    """Find menu items semantically similar to a natural-language query."""
    limit = settings.search_default_limit if limit is None else limit
    threshold = (
        settings.search_default_threshold if threshold is None else threshold
    )
    _validate_query(query)
    _validate_limit(limit)
    if not 0 <= threshold <= 1:
        raise ValueError("Search threshold must be between zero and one.")

    result = create_supabase_client().rpc(
        "match_menu_items",
        {
            "query_embedding": embed_query(query),
            "match_threshold": threshold,
            "match_count": limit,
        },
    ).execute()
    return result.data or []


def search_menu_items_exact(
    query: str, *, limit: int | None = None
) -> list[dict[str, object]]:
    """Find menu items matching the query using PostgreSQL full-text search."""
    limit = settings.search_default_limit if limit is None else limit
    _validate_query(query)
    _validate_limit(limit)

    result = create_supabase_client().rpc(
        "search_menu_items_exact",
        {"search_query": query.strip(), "match_count": limit},
    ).execute()
    return result.data or []


def search_menu_items_hybrid(
    query: str,
    *,
    limit: int | None = None,
    threshold: float | None = None,
    semantic_weight: float = 0.7,
    exact_weight: float = 0.3,
) -> list[dict[str, object]]:
    """Rank menu items using both semantic similarity and exact text matches."""
    limit = settings.search_default_limit if limit is None else limit
    threshold = (
        settings.search_default_threshold if threshold is None else threshold
    )
    _validate_query(query)
    _validate_limit(limit)
    if not 0 <= threshold <= 1:
        raise ValueError("Search threshold must be between zero and one.")
    if semantic_weight < 0 or exact_weight < 0:
        raise ValueError("Search weights must not be negative.")
    if semantic_weight + exact_weight <= 0:
        raise ValueError("At least one search weight must be greater than zero.")

    result = create_supabase_client().rpc(
        "hybrid_search_menu_items",
        {
            "query_embedding": embed_query(query),
            "search_query": query.strip(),
            "match_threshold": threshold,
            "match_count": limit,
            "semantic_weight": semantic_weight,
            "exact_weight": exact_weight,
        },
    ).execute()
    return result.data or []
