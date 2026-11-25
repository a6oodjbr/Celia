from typing import TypedDict


class MenuRetrievalResult(TypedDict):
    results: list[dict[str, object]]
    matched_query: bool
    matched_filters: bool
    filter_compliant: bool
    fallback_used: bool
    status: str
    diagnostics: dict[str, object]
