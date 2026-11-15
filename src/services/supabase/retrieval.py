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
    diagnostics: dict[str, object]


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
# Vector similarity is useful for recall, but the final ordering also uses
# lexical evidence.  Fetch a wider pool so a relevant item with a slightly
# weaker embedding is still available to the reranker.
_SEARCH_OVERFETCH_MULTIPLIER = 6
_SEARCH_OVERFETCH_LIMIT = 100
_TOKEN_PATTERN = re.compile(r"[a-z0-9]+")
_NEGATION_WORDS = {"no", "not", "nothing", "without", "excluding", "exclude"}
_STOP_WORDS = {
    "a", "an", "and", "as", "at", "can", "for", "from", "i", "in", "me",
    "of", "on", "or", "something", "that", "the", "to", "want", "with",
    "item", "items", "dish", "dishes", "meal", "meals", "food", "option",
    "options",
}
_NUMBER_PATTERN = re.compile(r"\b\d+(?:\.\d+)?\b")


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

    category = filters.get("category")
    price_method = filters.get("price_estimation_method")
    popular = filters.get("popular")
    if category is not None and (not isinstance(category, str) or not category.strip()):
        raise TypeError("The category filter must be a non-empty string or None.")
    if price_method is not None and (
        not isinstance(price_method, str) or not price_method.strip()
    ):
        raise TypeError(
            "The price_estimation_method filter must be a non-empty string or None."
        )
    if popular is not None and not isinstance(popular, bool):
        raise TypeError("The popular filter must be a boolean or None.")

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
    for name, value in (
        ("price", exact_price),
        ("min_price", min_price),
        ("max_price", max_price),
        ("min_calories", min_calories),
        ("max_calories", max_calories),
    ):
        if value is not None and value < 0:
            raise ValueError(f"The {name} filter must not be negative.")
    if min_price is not None and max_price is not None and min_price > max_price:
        raise ValueError("Minimum price must not exceed maximum price.")
    if (
        min_calories is not None
        and max_calories is not None
        and min_calories > max_calories
    ):
        raise ValueError("Minimum calories must not exceed maximum calories.")

    tags = filters.get("tags")
    if tags is not None and (
        not isinstance(tags, list)
        or not all(isinstance(tag, str) and tag.strip() for tag in tags)
    ):
        raise ValueError("The tags filter must be a list of non-empty strings.")

    normalized = {
        "filter_category": (
            category.strip().lower() if category else None
        ),
        "filter_min_price": min_price,
        "filter_max_price": max_price,
        "filter_min_calories": min_calories,
        "filter_max_calories": max_calories,
        "filter_popular": popular,
        "filter_price_estimation_method": (
            price_method.strip().lower() if price_method
            else None
        ),
        "filter_tags": (
            list(dict.fromkeys(tag.strip().lower() for tag in tags)) if tags else None
        ),
    }
    return normalized


def _search_tokens(value: object) -> set[str]:
    return {_normalize_token(token) for token in _TOKEN_PATTERN.findall(str(value).lower())}


def _normalize_token(token: str) -> str:
    """Normalize the simple inflections common in menu search text."""
    if len(token) > 4 and token.endswith("ies"):
        return token[:-3] + "y"
    if len(token) > 4 and token.endswith(("ches", "shes", "xes", "zes")):
        return token[:-2]
    if len(token) > 3 and token.endswith("s") and not token.endswith("ss"):
        return token[:-1]
    return token


def _query_terms(query: str) -> tuple[set[str], set[str]]:
    """Return useful positive and explicitly negated query terms.

    The old reranker treated every word equally.  That made queries such as
    ``not a sandwich`` reward sandwiches because ``sandwich`` was a lexical
    hit.  This deliberately small parser is safer than attempting general
    natural-language parsing, while handling the negation patterns used by
    menu search.
    """
    tokens = _search_tokens(query)
    negated: set[str] = set()
    query_tokens = list(_TOKEN_PATTERN.findall(query.lower()))
    for index, token in enumerate(query_tokens):
        if token not in _NEGATION_WORDS:
            continue
        for following in query_tokens[index + 1 : index + 4]:
            if following in {"and", "or", "but"}:
                continue
            if following in _STOP_WORDS or following in _NEGATION_WORDS:
                continue
            negated.add(_normalize_token(following))
            # Treat "black coffee" as one exclusion concept: exclude black
            # items, not every item whose metadata happens to mention coffee.
            next_index = query_tokens.index(following, index + 1) + 1
            if next_index >= len(query_tokens) or query_tokens[next_index] not in {
                "and", "or", "but"
            }:
                break
    positive = tokens - _STOP_WORDS - _NEGATION_WORDS - negated
    return positive, negated


def _query_constraints(query: str) -> dict[str, float | bool]:
    """Extract explicit numeric and popularity intent for reranking only."""
    lowered = query.lower()
    numbers = [float(value) for value in _NUMBER_PATTERN.findall(lowered)]
    constraints: dict[str, float | bool] = {}
    if "popular" in lowered:
        constraints["popular"] = True
    if numbers:
        if any(phrase in lowered for phrase in ("under", "no more than", "up to")):
            if "calor" in lowered:
                constraints["max_calories"] = numbers[-1]
            elif any(word in lowered for word in ("$", "dollar", "price", "cost")):
                constraints["max_price"] = numbers[-1]
        elif "between" in lowered and len(numbers) >= 2:
            if "calor" in lowered:
                constraints["min_calories"] = numbers[-2]
                constraints["max_calories"] = numbers[-1]
            elif any(word in lowered for word in ("$", "dollar", "price", "cost")):
                constraints["min_price"] = numbers[-2]
                constraints["max_price"] = numbers[-1]
    return constraints


def _field_tokens(item: dict[str, object], field: str) -> set[str]:
    value = item.get(field, "")
    if isinstance(value, list):
        value = " ".join(str(part) for part in value)
    return _search_tokens(value)


def _normalized_text(value: object) -> str:
    return " ".join(
        _normalize_token(token)
        for token in _TOKEN_PATTERN.findall(str(value).lower())
    )


def _excluded_by_query(item: dict[str, object], negated_tokens: set[str]) -> bool:
    if not negated_tokens:
        return False
    # Ingredients and tags are structured source data.  Name is included for
    # explicit exclusions such as "not a burger"; descriptions are not used
    # because they commonly contain comparative or incidental wording.
    structured = (
        _field_tokens(item, "ingredients")
        | _field_tokens(item, "tags")
        | _field_tokens(item, "name")
    )
    return bool(structured & negated_tokens)


def _rerank_results(
    query: str, results: list[dict[str, object]], match_count: int
) -> list[dict[str, object]]:
    """Blend vector similarity with weighted, negation-aware lexical matches."""
    query_tokens, negated_tokens = _query_terms(query)
    constraints = _query_constraints(query)
    results = [item for item in results if not _excluded_by_query(item, negated_tokens)]
    if not query_tokens:
        return results[:match_count]

    def score(item: dict[str, object]) -> tuple[float, float, str]:
        name_tokens = _field_tokens(item, "name")
        ingredient_tokens = _field_tokens(item, "ingredients")
        tag_tokens = _field_tokens(item, "tags")
        category_tokens = _field_tokens(item, "category")
        description_tokens = _field_tokens(item, "description")
        denominator = len(query_tokens)
        searchable_tokens = (
            name_tokens
            | ingredient_tokens
            | tag_tokens
            | category_tokens
            | description_tokens
        )
        metadata_coverage = len(query_tokens & searchable_tokens) / denominator
        name_coverage = len(query_tokens & name_tokens) / denominator
        exact_name = float(
            _normalized_text(item.get("name", ""))
            == _normalized_text(query)
            and bool(query_tokens)
        )
        ingredient_match = len(query_tokens & ingredient_tokens) / denominator
        tag_match = len(query_tokens & tag_tokens) / denominator
        category_match = len(query_tokens & category_tokens) / denominator
        description_match = len(query_tokens & description_tokens) / denominator
        negated_overlap = len(negated_tokens & (name_tokens | ingredient_tokens | tag_tokens))
        similarity = float(item.get("similarity", 0) or 0)
        constraint_score = 0.0
        if "popular" in constraints:
            constraint_score += (
                settings.rerank_popular_weight
                if bool(item.get("popular"))
                else -settings.rerank_popular_weight
            )
        for field, minimum_key, maximum_key in (
            ("price", "min_price", "max_price"),
            ("calories", "min_calories", "max_calories"),
        ):
            minimum = constraints.get(minimum_key)
            maximum = constraints.get(maximum_key)
            if minimum is None and maximum is None:
                continue
            value = item.get(field)
            if not isinstance(value, (int, float)):
                continue
            matches = (
                (minimum is None or value >= minimum)
                and (maximum is None or value <= maximum)
            )
            constraint_score += (
                settings.rerank_constraint_match_weight
                if matches
                else -settings.rerank_constraint_mismatch_penalty
            )
        blended = (
            similarity
            + exact_name * settings.rerank_name_exact_weight
            + metadata_coverage * settings.rerank_metadata_coverage_weight
            + name_coverage * settings.rerank_name_coverage_weight
            + ingredient_match * settings.rerank_ingredient_weight
            + tag_match * settings.rerank_tag_weight
            + category_match * settings.rerank_category_weight
            + description_match * settings.rerank_description_weight
            - negated_overlap * settings.rerank_negation_penalty
            + constraint_score
        )
        return blended, similarity, str(item.get("id", ""))

    return sorted(
        results,
        key=lambda item: (-score(item)[0], -score(item)[1], score(item)[2]),
    )[:match_count]


def _rerank_results_baseline(
    query: str, results: list[dict[str, object]], match_count: int
) -> list[dict[str, object]]:
    """Apply the pre-enhancement lexical reranker for comparison experiments."""
    query_tokens, negated_tokens = _query_terms(query)
    if not query_tokens:
        return results[:match_count]

    def score(item: dict[str, object]) -> tuple[float, float]:
        searchable = set().union(
            *(
                _field_tokens(item, field)
                for field in ("name", "category", "description", "ingredients", "tags")
            )
        )
        coverage = len(query_tokens & searchable) / len(query_tokens)
        name_coverage = len(query_tokens & _field_tokens(item, "name")) / len(query_tokens)
        negated_overlap = len(
            negated_tokens & (searchable | _field_tokens(item, "name"))
        )
        similarity = float(item.get("similarity", 0) or 0)
        return (
            similarity + coverage * 0.045 + name_coverage * 0.035
            - negated_overlap * 0.12,
            similarity,
        )

    return sorted(results, key=score, reverse=True)[:match_count]


def _price_relaxation_params(
    normalized_filters: dict[str, object],
    *,
    exact_price_requested: bool,
) -> list[dict[str, object]]:
    """Build one symmetric price interval without relaxing other filters."""
    if not exact_price_requested:
        return []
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
    *,
    candidate_count: int | None = None,
    diagnostics: bool = False,
    reranker: str = "enhanced",
) -> MenuRetrievalResult:
    """Retrieve up to ``k`` items with metadata filtering and ranked fallback.

    An exact ``price`` filter is tried first; when it has no matches, the
    search retries within a symmetric price interval while keeping all other
    filters unchanged.
    """
    query = _validate_query(query)
    if reranker not in {"enhanced", "baseline"}:
        raise ValueError("Reranker must be 'enhanced' or 'baseline'.")
    normalized_filters = _validate_filters(filters)
    match_count = settings.search_default_limit if k is None else k
    if isinstance(match_count, bool) or not isinstance(match_count, int):
        raise TypeError("Search limit must be an integer.")
    if match_count <= 0:
        raise ValueError("Search limit must be greater than zero.")
    if candidate_count is not None and (
        isinstance(candidate_count, bool)
        or not isinstance(candidate_count, int)
        or candidate_count < match_count
    ):
        raise ValueError("Candidate count must be an integer at least as large as k.")
    threshold = settings.search_default_threshold
    if not 0 <= threshold <= 1:
        raise ValueError("Search threshold must be between zero and one.")

    rpc = create_supabase_client().rpc
    requested_candidate_count = candidate_count
    candidate_count = (
        min(
            max(match_count * _SEARCH_OVERFETCH_MULTIPLIER, match_count),
            _SEARCH_OVERFETCH_LIMIT,
        )
        if candidate_count is None
        else candidate_count
    )
    common_params = {
        "query_embedding": embed_query(query),
        "match_threshold": threshold,
        "match_count": candidate_count,
        **normalized_filters,
    }
    filtered_results = rpc("match_menu_items", common_params).execute().data or []
    initial_results = list(filtered_results)
    rerank = _rerank_results if reranker == "enhanced" else _rerank_results_baseline
    has_filters = any(value is not None for value in normalized_filters.values())
    if filtered_results:
        filtered_results = rerank(query, filtered_results, match_count)
        result = {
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
        if diagnostics:
            result["diagnostics"] = {
                "candidate_count": len(initial_results),
                "initial_candidate_ids": [
                    str(item["id"]) for item in initial_results if item.get("id") is not None
                ],
                "final_result_ids": [
                    str(item["id"]) for item in filtered_results if item.get("id") is not None
                ],
                "reranker": reranker,
                "requested_candidate_count": requested_candidate_count,
            }
        else:
            result["diagnostics"] = {}
        return result

    for relaxed_filters in _price_relaxation_params(
        normalized_filters, exact_price_requested="price" in filters
    ):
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
            relaxed_results = rerank(query, relaxed_results, match_count)
            return {
                "results": relaxed_results,
                "matched_query": True,
                "matched_filters": False,
                "filter_compliant": False,
                "fallback_used": True,
                "status": "price_interval_fallback",
                "diagnostics": {},
            }

    if not has_filters:
        return {
            "results": [],
            "matched_query": False,
            "matched_filters": True,
            "filter_compliant": True,
            "fallback_used": False,
            "status": "no_semantic_match",
            "diagnostics": {},
        }

    # Never silently return results that violate explicit metadata constraints.
    # Price-only relaxation is handled above and is explicitly labelled.
    return {
        "results": [],
        "matched_query": False,
        "matched_filters": False,
        "filter_compliant": False,
        "fallback_used": False,
        "status": "no_filter_compliant_match",
        "diagnostics": {},
    }
