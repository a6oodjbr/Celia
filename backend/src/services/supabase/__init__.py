"""Supabase services grouped by responsibility, loaded on demand."""

from importlib import import_module

_EXPORTS = {
    "check_supabase_connection": ("src.services.supabase.client", "check_supabase_connection"),
    "create_supabase_client": ("src.services.supabase.client", "create_supabase_client"),
    "is_supabase_configured": ("src.services.supabase.client", "is_supabase_configured"),
    "sync_foods_to_supabase": ("src.services.supabase.indexing", "sync_foods_to_supabase"),
    "retrieve_menu": ("src.services.supabase.retrieval", "retrieve_menu"),
    "save_order": ("src.services.supabase.orders", "save_order"),
    "save_conversation": ("src.services.supabase.conversations", "save_conversation"),
}

__all__ = list(_EXPORTS)


def __getattr__(name: str):
    try:
        module_name, attribute = _EXPORTS[name]
    except KeyError as exc:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}") from exc
    return getattr(import_module(module_name), attribute)
