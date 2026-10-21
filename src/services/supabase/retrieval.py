"""Semantic menu retrieval from Supabase."""

from src.services.supabase.client import create_supabase_client
from src.services.supabase.embeddings import embed_query
from src.config.settings import settings


def search_menu_items(
    query: str, *, limit: int | None = None, threshold: float | None = None
) -> list[dict[str, object]]:
    """Find menu items semantically similar to a natural-language query."""
    limit = settings.search_default_limit if limit is None else limit
    threshold = (
        settings.search_default_threshold if threshold is None else threshold
    )
    if limit <= 0:
        raise ValueError("Search limit must be greater than zero.")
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
