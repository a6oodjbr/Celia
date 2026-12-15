"""Persistence for chat conversation summaries."""

from collections.abc import Sequence

from src.services.supabase.client import create_supabase_client


def save_conversation(
    user_id: str,
    session_id: str,
    summary: str,
    allergies: Sequence[str],
) -> str:
    """Upsert a conversation summary and return its database ID."""
    normalized_user_id = user_id.strip()
    normalized_session_id = session_id.strip()
    if not normalized_user_id:
        raise ValueError("user_id is required to save a conversation.")
    if not normalized_session_id:
        raise ValueError("session_id is required to save a conversation.")
    if not summary.strip():
        raise ValueError("summary is required to save a conversation.")

    response = create_supabase_client().rpc(
        "upsert_conversation",
        {
            "p_user_id": normalized_user_id,
            "p_session_id": normalized_session_id,
            "p_summary": summary.strip(),
            "p_allergies": list(allergies),
        },
    ).execute()
    rows = response.data or []
    if not rows or not rows[0].get("id"):
        raise RuntimeError("The database did not return the conversation ID.")
    return str(rows[0]["id"])
