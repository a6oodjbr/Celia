"""Semantic menu retrieval from Supabase."""

from src.services.supabase.client import create_supabase_client
from src.services.supabase.embeddings import embed_query


def search_menu_items(
    query: str, *, limit: int = 10, threshold: float = 0.2
) -> list[dict[str, object]]:
    """Find menu items semantically similar to a natural-language query."""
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
