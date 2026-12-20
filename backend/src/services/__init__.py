"""Public service APIs, loaded on demand to keep optional dependencies lazy."""

from importlib import import_module

_EXPORTS = {
    "configure_scraping_logging": ("src.services.observability", "configure_scraping_logging"),
    "collect_case_actuals": ("src.services.evaluation", "collect_case_actuals"),
    "collect_dataset_actuals": ("src.services.evaluation", "collect_dataset_actuals"),
    "evaluate_candidate_counts": ("src.services.evaluation", "evaluate_candidate_counts"),
    "evaluate_dataset": ("src.services.evaluation", "evaluate_dataset"),
    "load_agent_dataset": ("src.services.evaluation", "load_agent_dataset"),
    "populate_dataset_actuals": ("src.services.evaluation", "populate_dataset_actuals"),
    "run_menu_pipeline": ("src.services.pipeline", "run_menu_pipeline"),
    "process_foods": ("src.services.scraping", "process_foods"),
    "scrape_foods": ("src.services.scraping", "scrape_foods"),
    "save_to_json": ("src.services.storage", "save_to_json"),
    "check_supabase_connection": ("src.services.supabase", "check_supabase_connection"),
    "is_supabase_configured": ("src.services.supabase", "is_supabase_configured"),
    "retrieve_menu": ("src.services.supabase", "retrieve_menu"),
    "sync_foods_to_supabase": ("src.services.supabase", "sync_foods_to_supabase"),
}

__all__ = list(_EXPORTS)


def __getattr__(name: str):
    try:
        module_name, attribute = _EXPORTS[name]
    except KeyError as exc:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}") from exc
    return getattr(import_module(module_name), attribute)
