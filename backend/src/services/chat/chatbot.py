"""Groq-backed chatbot for Celia."""

import json
import logging
import math
import re
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Any, Callable, Literal, Mapping

import groq
from groq import Groq

from src.config.settings import settings
from src.dtos.chat_history import ChatHistory
from src.dtos.order_state import OrderChange, OrderItem, OrderState
from src.services.supabase.retrieval import retrieve_menu
from src.services.supabase.client import create_supabase_client
from src.services.supabase.orders import save_order
from src.services.supabase.conversations import save_conversation
from src.services.chat.prompts import (
    FORMULATE_QUERY_SYSTEM_PROMPT,
    FORMULATE_QUERY_USER_PROMPT,
    GENERATE_ANSWER_SYSTEM_PROMPT,
    GENERATE_ANSWER_USER_PROMPT,
    CALORIE_ESTIMATION_SYSTEM_PROMPT,
    CALORIE_ESTIMATION_USER_PROMPT,
    INTENTS,
    MENU_METADATA_SCHEMA,
)

logger = logging.getLogger(__name__)


def _prefers_arabic(query: str) -> bool:
    arabic = sum("ا" <= char <= "ي" or char in "ءآأؤإئ" for char in query)
    latin = sum(char.isascii() and char.isalpha() for char in query)
    return arabic > latin


# One bounded retry for transient API failures / malformed JSON.
_MAX_ATTEMPTS = 2
_STRICT_JSON_MODELS = {"openai/gpt-oss-20b", "openai/gpt-oss-120b"}
_METADATA_SCHEMA = json.loads(MENU_METADATA_SCHEMA)
_SUPPORTED_CATEGORIES = set(_METADATA_SCHEMA["category"]["allowed_values"])
_NUMERIC_FILTERS = (
    "price",
    "min_price",
    "max_price",
    "min_calories",
    "max_calories",
)

_DEFAULT_INTENT = "recommend"
# Intents that talk about specific, already-known items.
_ITEM_INTENTS = {"item_details", "customization", "order"}

_MAX_K = 20
_HISTORY_TURNS = 4
_DOC_CACHE_SIZE = 60

# Filters the planner infers loosely. When a search returns nothing they are
# dropped first (then category). Explicit price/calorie bounds are never
# dropped: silently ignoring "under $15" would be worse than "no results".
_RELAXATION_ORDER = (
    ("tags", "popular"),
    ("category",),
)

_NO_LOOKUP_NOTE = "No menu lookup was needed for this message. State no menu facts."
_RELAXED_NOTE = (
    "No item matched every requested filter, so the search was widened "
    "(ignored: {dropped}). Present these as the closest matches, not exact ones."
)
_NO_RESULTS_NOTE = "The menu search returned nothing for this request."


# --------------------------------------------------------------------------- #
# JSON helpers
# --------------------------------------------------------------------------- #
def _reject_nonstandard_json_constant(value: str) -> None:
    raise ValueError(f"{value} is not a valid JSON value.")


def _parse_json_object(response_text: str, purpose: str) -> dict[str, object]:
    """Parse a JSON object returned by Groq, allowing a Markdown code fence."""
    content = response_text.strip()
    if not content:
        raise RuntimeError(f"Groq returned an empty response for {purpose}.")
    if content.startswith("```") and content.endswith("```"):
        content = "\n".join(content.splitlines()[1:-1]).strip()

    try:
        result = json.loads(content, parse_constant=_reject_nonstandard_json_constant)
    except (json.JSONDecodeError, ValueError) as exc:
        # The model occasionally wraps the object in a sentence. Parse the
        # outermost {...} instead of failing the turn.
        start = content.find("{")
        end = content.rfind("}")
        if start < 0 or end <= start:
            raise RuntimeError(f"Groq returned invalid JSON for {purpose}.") from exc
        try:
            result = json.loads(
                content[start : end + 1],
                parse_constant=_reject_nonstandard_json_constant,
            )
        except (json.JSONDecodeError, ValueError) as nested_exc:
            raise RuntimeError(
                f"Groq returned invalid JSON for {purpose}."
            ) from nested_exc
    if not isinstance(result, dict):
        raise RuntimeError(f"Groq returned an invalid JSON object for {purpose}.")
    return result


def _nullable_schema(schema: dict[str, object]) -> dict[str, object]:
    return {"anyOf": [schema, {"type": "null"}]}


def _plan_response_schema() -> dict[str, object]:
    metadata_properties: dict[str, object] = {
        "category": _nullable_schema(
            {"type": "string", "enum": sorted(_SUPPORTED_CATEGORIES)}
        ),
        "price": _nullable_schema({"type": "number"}),
        "min_price": _nullable_schema({"type": "number"}),
        "max_price": _nullable_schema({"type": "number"}),
        "min_calories": _nullable_schema({"type": "number"}),
        "max_calories": _nullable_schema({"type": "number"}),
        "popular": _nullable_schema({"type": "boolean"}),
        "tags": _nullable_schema({"type": "array", "items": {"type": "string"}}),
    }
    # Key order matters: the model decides the intent before anything else.
    return {
        "type": "object",
        "properties": {
            "intent": {"type": "string", "enum": list(INTENTS)},
            "order_action": {"type": "string", "enum": ["none", "update", "submit"]},
            "order_changes": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "action": {
                            "type": "string",
                            "enum": [
                                "add",
                                "set_quantity",
                                "remove",
                                "set_customizations",
                            ],
                        },
                        "name": {"type": "string"},
                        "quantity": _nullable_schema({"type": "integer", "minimum": 1}),
                        "customizations": {
                            "type": "array",
                            "items": {"type": "string"},
                        },
                    },
                    "required": [
                        "action",
                        "name",
                        "quantity",
                        "customizations",
                    ],
                    "additionalProperties": False,
                },
            },
            "referenced_items": {"type": "array", "items": {"type": "string"}},
            "formulated_query": {"type": "string"},
            "metadata_filters": {
                "type": "object",
                "properties": metadata_properties,
                "required": list(metadata_properties),
                "additionalProperties": False,
            },
            "k": _nullable_schema({"type": "integer"}),
            "allergy_status": {
                "type": "string",
                "enum": ["unknown", "has_allergies", "no_allergies"],
            },
            "allergies": {
                "type": "array",
                "items": {"type": "string"},
            },
            "preference_updates": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "action": {"type": "string", "enum": ["add", "remove", "set"]},
                        "kind": {
                            "type": "string",
                            "enum": [
                                "favorite_food",
                                "disliked_ingredient",
                                "dietary_preference",
                                "budget",
                            ],
                        },
                        "value": {"type": "string"},
                    },
                    "required": ["action", "kind", "value"],
                    "additionalProperties": False,
                },
            },
        },
        "required": [
            "intent",
            "order_action",
            "order_changes",
            "referenced_items",
            "formulated_query",
            "metadata_filters",
            "k",
            "allergy_status",
            "allergies",
            "preference_updates",
        ],
        "additionalProperties": False,
    }


# --------------------------------------------------------------------------- #
# API error helpers
# --------------------------------------------------------------------------- #
def _is_retryable_api_error(error: groq.APIError) -> bool:
    if isinstance(
        error,
        (groq.APIConnectionError, groq.RateLimitError, groq.InternalServerError),
    ):
        return True
    status_code = getattr(error, "status_code", None)
    return status_code in {408, 429} or (
        isinstance(status_code, int) and status_code >= 500
    )


def _error_details(error: groq.APIError) -> dict[str, object]:
    body = getattr(error, "body", None)
    details = body.get("error") if isinstance(body, dict) else None
    return details if isinstance(details, dict) else {}


def _is_json_validation_error(error: groq.APIError) -> bool:
    """Return whether Groq rejected a generated strict-schema response."""
    return (
        getattr(error, "status_code", None) == 400
        and _error_details(error).get("code") == "json_validate_failed"
    )


# --------------------------------------------------------------------------- #
# Plan normalisation (lenient: repair instead of raising)
# --------------------------------------------------------------------------- #
def _normalize_name(name: str) -> str:
    return re.sub(r"[\W_]+", " ", name.casefold()).strip()


def _menu_option(groups: list[dict], requested: str) -> str | None:
    """Prefer exact option labels, then allow a group suffix like BBQ dip."""
    key = _normalize_name(requested)
    exact, qualified = [], []
    for group in groups:
        if not isinstance(group, dict):
            continue
        category = _normalize_name(group.get("name") or "").removeprefix("choose a ")
        for option in group.get("options") or []:
            label = option.get("name") if isinstance(option, dict) else option
            if not isinstance(label, str) or not label.strip():
                continue
            name = _normalize_name(label)
            if key == name:
                exact.append(label)
            elif category and key == f"{name} {category}":
                qualified.append(label)
    matches = exact or qualified
    return matches[0] if len(matches) == 1 else None


def _is_number(value: object) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
        and value >= 0
    )


def _clean_filters(raw: object) -> dict[str, object]:
    """Keep only valid filter values; drop anything malformed.

    A single bad value used to fail the whole planning call (and burn a retry).
    Dropping it only loosens the search, which the semantic query still covers.
    """
    if not isinstance(raw, dict):
        return {}
    clean: dict[str, object] = {}

    category = raw.get("category")
    if isinstance(category, str) and category.strip().lower() in _SUPPORTED_CATEGORIES:
        clean["category"] = category.strip().lower()

    for key in _NUMERIC_FILTERS:
        if _is_number(raw.get(key)):
            clean[key] = raw[key]

    if isinstance(raw.get("popular"), bool):
        clean["popular"] = raw["popular"]

    tags = raw.get("tags")
    if isinstance(tags, list):
        cleaned_tags = list(
            dict.fromkeys(
                tag.strip().lower()
                for tag in tags
                if isinstance(tag, str) and tag.strip()
            )
        )
        if cleaned_tags:
            clean["tags"] = cleaned_tags

    # An exact price cannot be combined with a range; keep the range.
    if "price" in clean and ("min_price" in clean or "max_price" in clean):
        del clean["price"]
    for low, high in (("min_price", "max_price"), ("min_calories", "max_calories")):
        if low in clean and high in clean and clean[low] > clean[high]:
            clean[low], clean[high] = clean[high], clean[low]
    return clean


def _clean_order_changes(raw: object) -> list[OrderChange] | None:
    if not isinstance(raw, list):
        return None
    clean: list[OrderChange] = []
    for change in raw:
        if not isinstance(change, dict):
            return None
        action = change.get("action")
        name = change.get("name")
        quantity = change.get("quantity")
        customizations = change.get("customizations")
        if (
            not isinstance(action, str)
            or action
            not in {
                "add",
                "set_quantity",
                "remove",
                "set_customizations",
            }
            or not isinstance(name, str)
            or not name.strip()
            or not isinstance(customizations, list)
            or any(
                not isinstance(value, str) or not value.strip()
                for value in customizations
            )
        ):
            return None
        needs_quantity = action in {"add", "set_quantity"}
        if needs_quantity and (
            isinstance(quantity, bool) or not isinstance(quantity, int) or quantity <= 0
        ):
            return None
        if not needs_quantity and quantity is not None:
            return None
        clean.append(
            {
                "action": action,
                "name": name.strip(),
                "quantity": quantity,
                "customizations": [value.strip() for value in customizations],
            }
        )
    return clean


def _normalize_implicit_add_quantity(
    query: str, changes: list[OrderChange]
) -> list[OrderChange]:
    """Treat natural-language additions as increments, not replacement totals."""
    if not re.search(
        r"\b(?:another\s+(?:one|single)|one\s+more|another)\b", query, re.IGNORECASE
    ):
        return changes
    normalized: list[OrderChange] = []
    for change in changes:
        if change["action"] == "add":
            normalized.append({**change, "quantity": 1})
        else:
            normalized.append(change)
    return normalized


def _relaxation_steps(filters: dict[str, object]):
    """Yield (looser_filters, dropped_keys), loosest-last."""
    current = dict(filters)
    for dropped in _RELAXATION_ORDER:
        relaxed = {k: v for k, v in current.items() if k not in dropped}
        if relaxed != current:
            yield relaxed, [k for k in dropped if k in current]
            current = relaxed


class Chatbot:
    """Waitress chatbot: plan the turn, retrieve only when needed, answer."""

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        client: Groq | None = None,
        user_id: str | None = None,
        order_saver: Callable[[str, list[OrderItem]], str] | None = None,
        session_id: str = "default",
        conversation_saver: Callable[[str, str, str, list[str]], str] | None = None,
        raise_api_errors: bool = False,
    ) -> None:
        self.api_key = api_key if api_key is not None else settings.groq_api_key
        self.model = model if model is not None else settings.groq_model
        if client is None:
            if not self.api_key:
                raise ValueError(
                    "GROQ_API_KEY must be configured to use the chat service."
                )
            client = Groq(api_key=self.api_key)
        self.client = client
        self.user_id = user_id.strip() if isinstance(user_id, str) else None
        self.session_id = session_id.strip() or "default"
        self.order_saver = order_saver or save_order
        self.conversation_saver = conversation_saver or save_conversation
        self.raise_api_errors = raise_api_errors
        self.conversation_id: str | None = None
        self.conversation_summary = ""
        self.user_profile: dict[str, object] = {
            "allergies": [],
            "allergies_confirmed": False,
            "favorite_foods": [],
            "disliked_ingredients": [],
            "dietary_preferences": [],
            "budget": None,
            "frequent_orders": [],
        }
        self.order_id: str | None = None
        self.history = ChatHistory()
        self.order: OrderState = {"status": "draft", "items": []}
        self.last_intent: str | None = None
        self.last_formulated_query: str | None = None
        self.last_retrieved_count = 0
        self.last_retrieval_skipped = False
        self.last_recommendations: list[dict] = []
        self.last_plan: dict[str, object] = {}
        # Menu records seen so far, keyed by normalised item name. Follow-ups
        # about an item the guest already saw are answered from here instead of
        # hitting the database again.
        self._doc_cache: OrderedDict[str, dict] = OrderedDict()
        self._load_customer_memory()

    def _load_customer_memory(self) -> None:
        """Load durable memory best-effort; guest or database failures are harmless."""
        if not self.user_id or self.user_id.startswith("guest-"):
            return
        try:
            from src.services.supabase.customer_memory import load_customer_memory

            memory = load_customer_memory(self.user_id)
            for key in (
                "favorite_foods",
                "disliked_ingredients",
                "dietary_preferences",
                "budget",
                "allergies",
                "allergies_confirmed",
                "frequent_orders",
                "recent_summaries",
            ):
                if key in memory:
                    self.user_profile[key] = memory[key]
        except Exception as exc:
            logger.warning("Customer memory retrieval failed: %s", exc)

    def _apply_preference_updates(self, updates: object) -> bool:
        if not isinstance(updates, list):
            return False
        changed = False
        keys = {
            "favorite_food": "favorite_foods",
            "disliked_ingredient": "disliked_ingredients",
            "dietary_preference": "dietary_preferences",
            "budget": "budget",
        }
        for update in updates:
            if (
                not isinstance(update, dict)
                or update.get("kind") not in keys
                or not isinstance(update.get("value"), str)
            ):
                continue
            value = update["value"].strip()
            action = update.get("action")
            if not value or action not in {"add", "remove", "set"}:
                continue
            target = keys[update["kind"]]
            if target == "budget":
                new_value = value if action != "remove" else None
                changed = changed or self.user_profile.get(target) != new_value
                self.user_profile[target] = new_value
                continue
            current = self.user_profile.get(target)
            current = current if isinstance(current, list) else []
            normalized = value.casefold()
            opposite = {
                "favorite_foods": "disliked_ingredients",
                "disliked_ingredients": "favorite_foods",
            }.get(target)
            if action == "add" and opposite:
                prior = self.user_profile.get(opposite) or []
                kept = [
                    item for item in prior
                    if _normalize_name(item).removesuffix(" food")
                    != _normalize_name(value).removesuffix(" food")
                ]
                if kept != prior:
                    self.user_profile[opposite] = kept
                    changed = True
            if action == "add" and normalized not in [
                str(item).casefold() for item in current
            ]:
                current.append(value)
                changed = True
            elif action == "remove":
                filtered = [
                    item for item in current if str(item).casefold() != normalized
                ]
                changed = changed or filtered != current
                current = filtered
            self.user_profile[target] = current
        return changed

    def _persist_customer_memory(self) -> None:
        if not self.user_id or self.user_id.startswith("guest-"):
            return
        try:
            from src.services.supabase.customer_memory import save_customer_memory

            save_customer_memory(self.user_id, self.user_profile)
        except Exception as exc:
            logger.warning("Customer memory persistence failed: %s", exc)

    def set_allergies(self, allergies: list[str]) -> None:
        """Set the guest's allergy profile before starting a conversation."""
        cleaned = list(
            dict.fromkeys(
                allergy.strip().casefold()
                for allergy in allergies
                if isinstance(allergy, str) and allergy.strip()
            )
        )
        self.user_profile["allergies"] = cleaned
        self.user_profile["allergies_confirmed"] = True

    def _build_conversation_summary(self) -> str:
        """Build a compact summary from completed turns and the current order."""
        topics = [
            entry.formulated_query or entry.user_query
            for entry in self.history.entries
            if entry.formulated_query or entry.user_query
        ]
        summary_parts: list[str] = []
        allergies = self._allergy_terms()
        if allergies:
            summary_parts.append("Allergies: " + ", ".join(allergies) + ".")
        elif self.user_profile.get("allergies_confirmed"):
            summary_parts.append("Allergies: none reported.")
        if topics:
            summary_parts.append("Topics: " + "; ".join(topics[-5:]) + ".")
        if self.order["items"]:
            order_summary = "; ".join(
                f"{item['quantity']} x {item['name']}" for item in self.order["items"]
            )
            summary_parts.append(f"Current order: {order_summary}.")
        return " ".join(summary_parts)[:2000] or "Conversation started."

    def persist_conversation(self) -> None:
        """Persist the current summary without interrupting the chat response."""
        # Guests may place orders, but their conversation, preferences, and
        # allergy details must not become durable customer data.
        if (
            not self.user_id
            or self.user_id.startswith("guest-")
            or not self.history.entries
        ):
            return
        self.conversation_summary = self._build_conversation_summary()
        try:
            self.conversation_id = self.conversation_saver(
                self.user_id,
                self.session_id,
                self.conversation_summary,
                self._allergy_terms(),
            )
        except Exception as exc:
            logger.warning("Conversation summary persistence failed: %s", exc)

    # ------------------------------------------------------------------ #
    # Groq plumbing
    # ------------------------------------------------------------------ #
    def _complete(
        self,
        messages: list[dict[str, str]],
        max_tokens: int,
        temperature: float,
        response_format: dict[str, object] | None,
        reasoning_effort: str | None,
    ) -> str:
        request_kwargs: dict[str, object] = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature,
            "top_p": settings.groq_top_p,
            "max_tokens": max_tokens,
        }
        effort = reasoning_effort or settings.groq_reasoning_effort
        if effort:
            request_kwargs["reasoning_effort"] = effort
        if response_format is not None:
            request_kwargs["response_format"] = response_format

        completion = self.client.chat.completions.create(**request_kwargs)
        if not completion.choices:
            raise RuntimeError("Groq returned no chat choices.")
        content = completion.choices[0].message.content
        if content is None or not content.strip():
            # With reasoning models this usually means the token budget was
            # spent on reasoning (finish_reason == "length").
            raise RuntimeError(
                "Groq returned an empty response "
                f"(finish_reason={completion.choices[0].finish_reason})."
            )
        return content

    def _request_with_retry(
        self,
        messages: list[dict[str, str]],
        purpose: str,
        parse: Callable[[str], dict[str, object]],
        max_tokens: int,
        temperature: float,
        response_format: dict[str, object] | None = None,
        reasoning_effort: str | None = None,
        retry_hint: str = "",
    ) -> dict[str, object]:
        request_messages = list(messages)
        last_error: groq.APIError | RuntimeError | None = None
        attempt = 0
        while attempt < _MAX_ATTEMPTS:
            attempt += 1
            try:
                text = self._complete(
                    request_messages,
                    max_tokens,
                    temperature,
                    response_format,
                    reasoning_effort,
                )
                return parse(text)
            except groq.APIError as exc:
                last_error = exc
                self._log_failure(purpose, attempt, exc)
                if (
                    _is_json_validation_error(exc)
                    and isinstance(response_format, dict)
                    and response_format.get("type") == "json_schema"
                ):
                    # Strict schema rejected a usable generation. Fall back to
                    # plain JSON mode; this switch does not use up an attempt.
                    response_format = {"type": "json_object"}
                    attempt -= 1
                    continue
                if not _is_retryable_api_error(exc):
                    raise
            except RuntimeError as exc:
                last_error = exc
                logger.debug("Groq %s attempt %d failed: %s", purpose, attempt, exc)

            if attempt < _MAX_ATTEMPTS and retry_hint:
                request_messages.append({"role": "user", "content": retry_hint})

        assert last_error is not None
        raise last_error

    def _create_json_result(
        self,
        messages: list[dict[str, str]],
        purpose: str,
        response_schema: dict[str, object],
        validator: Callable[[dict[str, object]], dict[str, object]],
        max_tokens: int,
        temperature: float,
        text_json: bool = False,
        reasoning_effort: str | None = None,
    ) -> dict[str, object]:
        """Request, parse, and normalise a JSON response with one bounded retry."""
        if text_json:
            response_format = None
        elif self.model.lower() in _STRICT_JSON_MODELS:
            response_format = {
                "type": "json_schema",
                "json_schema": {
                    "name": purpose.replace(" ", "_"),
                    "strict": True,
                    "schema": response_schema,
                },
            }
        else:
            response_format = {"type": "json_object"}

        return self._request_with_retry(
            messages,
            purpose,
            parse=lambda text: validator(_parse_json_object(text, purpose)),
            max_tokens=max_tokens,
            temperature=temperature,
            response_format=response_format,
            reasoning_effort=reasoning_effort,
            retry_hint=(
                "Your previous response was empty or was not a valid JSON object. "
                "Return only the required JSON object."
            ),
        )

    @staticmethod
    def _log_failure(purpose: str, attempt: int, error: groq.APIError) -> None:
        details = _error_details(error)
        logger.warning(
            "Groq %s attempt %d/%d failed (%s, status=%s, code=%s, message=%s).",
            purpose,
            attempt,
            _MAX_ATTEMPTS,
            type(error).__name__,
            getattr(error, "status_code", None),
            details.get("code"),
            details.get("message"),
        )

    # ------------------------------------------------------------------ #
    # Planning
    # ------------------------------------------------------------------ #
    @classmethod
    def _normalize_plan(
        cls, result: dict[str, object], user_query: str
    ) -> dict[str, object]:
        """Turn whatever the model returned into a safe plan. Never raises."""
        intent = result.get("intent")
        intent = intent.strip().lower() if isinstance(intent, str) else ""
        if intent not in INTENTS:
            intent = _DEFAULT_INTENT

        formulated_query = result.get("formulated_query")
        if not isinstance(formulated_query, str) or not formulated_query.strip():
            formulated_query = user_query
        formulated_query = formulated_query.strip()

        referenced = result.get("referenced_items")
        referenced_items = (
            list(
                dict.fromkeys(
                    name.strip()
                    for name in referenced
                    if isinstance(name, str) and name.strip()
                )
            )
            if isinstance(referenced, list)
            else []
        )
        if intent not in _ITEM_INTENTS:
            referenced_items = []

        updates = cls._clean_preference_updates(result.get("preference_updates"))
        if intent == "chitchat" and updates:
            intent = "recommend"
        filters = (
            {}
            if intent == "chitchat"
            else _clean_filters(result.get("metadata_filters"))
        )

        k = result.get("k")
        if isinstance(k, float) and k.is_integer():
            k = int(k)
        if isinstance(k, bool) or not isinstance(k, int) or k <= 0:
            k = None
        else:
            k = min(k, _MAX_K)

        order_action = result.get("order_action", "none")
        if not isinstance(order_action, str) or order_action not in {
            "none",
            "update",
            "submit",
        }:
            order_action = "none"
        order_changes = _clean_order_changes(result.get("order_changes"))
        if order_action == "update" and not order_changes:
            order_action = "none"
        if order_action == "submit" and order_changes is None:
            order_action = "none"
        if intent != "order":
            order_action = "none"
        if order_action == "none":
            order_changes = []

        allergy_status = result.get("allergy_status")
        if allergy_status not in {"unknown", "has_allergies", "no_allergies"}:
            allergy_status = "unknown"
        raw_allergies = result.get("allergies")
        allergies = (
            list(
                dict.fromkeys(
                    allergy.strip().casefold()
                    for allergy in raw_allergies
                    if isinstance(allergy, str) and allergy.strip()
                )
            )
            if isinstance(raw_allergies, list)
            else []
        )
        if allergy_status == "no_allergies":
            allergies = []

        return {
            "intent": intent,
            "order_action": order_action,
            "order_changes": order_changes or [],
            "referenced_items": referenced_items,
            "formulated_query": formulated_query,
            "metadata_filters": filters,
            "k": k,
            "allergy_status": allergy_status,
            "allergies": allergies,
            "preference_updates": updates,
        }

    @staticmethod
    def _clean_preference_updates(raw: object) -> list[dict[str, str]]:
        if not isinstance(raw, list):
            return []
        allowed = {
            "favorite_food",
            "disliked_ingredient",
            "dietary_preference",
            "budget",
        }
        output = []
        for row in raw:
            if not isinstance(row, dict):
                continue
            action, kind, value = row.get("action"), row.get("kind"), row.get("value")
            if (
                action in {"add", "remove", "set"}
                and kind in allowed
                and isinstance(value, str)
                and value.strip()
            ):
                output.append(
                    {"action": action, "kind": kind, "value": value.strip()[:120]}
                )
        return output

    @staticmethod
    def _formulation_fallback(query: str) -> dict[str, object]:
        """Use the unfiltered user text rather than fail the entire chat turn."""
        return {
            "intent": _DEFAULT_INTENT,
            "referenced_items": [],
            "formulated_query": query.strip(),
            "metadata_filters": {},
            "k": None,
            "allergy_status": "unknown",
            "allergies": [],
        }

    def _update_allergies(self, plan: dict[str, object]) -> bool:
        status = plan.get("allergy_status")
        if status == "has_allergies":
            current = self._allergy_terms()
            reported = [
                allergy
                for allergy in plan.get("allergies", [])
                if isinstance(allergy, str) and allergy.strip()
            ]
            allergies = list(dict.fromkeys([*current, *reported]))
            changed = self.user_profile.get(
                "allergies"
            ) != allergies or self.user_profile.get("allergies_confirmed") != bool(
                allergies
            )
            self.user_profile["allergies"] = allergies
            self.user_profile["allergies_confirmed"] = bool(allergies)
            return changed
        elif status == "no_allergies":
            changed = (
                self.user_profile.get("allergies") != []
                or self.user_profile.get("allergies_confirmed") is not True
            )
            self.user_profile["allergies"] = []
            self.user_profile["allergies_confirmed"] = True
            return changed
        return False

    def _allergy_terms(self) -> list[str]:
        allergies = self.user_profile.get("allergies", [])
        return [allergy for allergy in allergies if isinstance(allergy, str)]

    def _filter_allergy_documents(self, documents: list[dict]) -> list[dict]:
        """Remove recommendation records whose menu text names an allergy."""
        terms = self._allergy_terms()
        if not terms:
            return documents

        safe_documents: list[dict] = []
        for document in documents:
            searchable_text = json.dumps(document, ensure_ascii=False).casefold()
            contains_allergen = any(
                re.search(rf"\b{re.escape(term)}(?:s)?\b", searchable_text)
                for term in terms
            )
            if not contains_allergen:
                safe_documents.append(document)
        return safe_documents

    def _format_history(self) -> str:
        stored = self.user_profile.get("recent_summaries", [])
        stored_text = (
            "\n".join(str(item) for item in stored if isinstance(item, str))
            if isinstance(stored, list)
            else ""
        )
        if not self.history.entries:
            return (
                "Previous session summaries:\n" + stored_text
                if stored_text
                else "No previous conversation."
            )
        formatted_entries = []
        for entry in list(self.history.entries)[-_HISTORY_TURNS:]:
            formatted_entries.append(
                f"User: {entry.user_query}\nAssistant: {entry.answer}"
            )
            if entry.formulated_query:
                formatted_entries.append(
                    f"Retrieval query used: {entry.formulated_query}"
                )
            if entry.menu_items:
                ranked_items = "\n".join(
                    f"{index}. {name}"
                    for index, name in enumerate(entry.menu_items, start=1)
                )
                formatted_entries.append(
                    f"Ranked menu items for that turn:\n{ranked_items}"
                )
        return (
            "Previous session summaries:\n" + stored_text + "\n" if stored_text else ""
        ) + "\n".join(formatted_entries)

    def formulate_query(self, query: str) -> dict[str, object]:
        """Classify the guest's intent and build a structured retrieval plan."""
        if not isinstance(query, str) or not query.strip():
            raise ValueError("The user query must not be empty.")

        return self._create_json_result(
            messages=[
                {"role": "system", "content": FORMULATE_QUERY_SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": FORMULATE_QUERY_USER_PROMPT.format(
                        conversation_history=self._format_history(),
                        current_order=json.dumps(self.order, ensure_ascii=False),
                        user_profile=json.dumps(self.user_profile, ensure_ascii=False),
                        user_query=query,
                    ),
                },
            ],
            purpose="query formulation",
            response_schema=_plan_response_schema(),
            validator=lambda result: self._normalize_plan(result, query),
            max_tokens=settings.groq_query_max_tokens,
            temperature=settings.groq_query_temperature,
            # Planning is a classification task; deep reasoning only adds latency.
            reasoning_effort=getattr(settings, "groq_query_reasoning_effort", None)
            or "low",
        )

    # ------------------------------------------------------------------ #
    # Retrieval
    # ------------------------------------------------------------------ #
    def _remember(self, documents: list[dict]) -> None:
        for doc in documents:
            name = doc.get("name") if isinstance(doc, dict) else None
            if not isinstance(name, str) or not name.strip():
                continue
            key = _normalize_name(name)
            self._doc_cache.pop(key, None)
            self._doc_cache[key] = doc
        while len(self._doc_cache) > _DOC_CACHE_SIZE:
            self._doc_cache.popitem(last=False)

    def _lookup_cached(self, names: list[str]) -> list[dict] | None:
        """Return cached records for every name, or None if any is missing."""
        found: dict[str, dict] = {}
        for name in names:
            key = _normalize_name(name)
            doc = self._doc_cache.get(key)
            if doc is None:
                return None
            found[key] = doc
        return list(found.values())

    @staticmethod
    def _search_menu(
        query: str, filters: dict[str, object], k: int | None
    ) -> tuple[list[dict], list[str]]:
        """Search, widening soft filters step by step if nothing matches."""
        documents = list(retrieve_menu(query=query, filters=filters, k=k)["results"])
        dropped_keys: list[str] = []
        if not documents:
            for relaxed, dropped in _relaxation_steps(filters):
                dropped_keys.extend(dropped)
                documents = list(
                    retrieve_menu(query=query, filters=relaxed, k=k)["results"]
                )
                if documents:
                    break
            if not documents:
                dropped_keys = []
        return documents, dropped_keys

    def _gather_documents(self, plan: dict[str, object]) -> tuple[list[dict], str]:
        """Decide whether the database is needed and return (records, note)."""
        self.last_retrieval_skipped = False
        intent = str(plan["intent"])
        referenced = list(plan["referenced_items"])
        notes: list[str] = []

        if intent == "chitchat":
            self.last_retrieval_skipped = True
            return [], _NO_LOOKUP_NOTE

        if intent == "item_details" and not referenced:
            self.last_retrieval_skipped = True
            return [], (
                "No specific menu item was identified. Ask which item the guest "
                "means before looking it up. Do not guess or state menu facts."
            )

        if referenced:
            cached = self._lookup_cached(referenced)
            if cached is not None:
                self.last_retrieval_skipped = True
                return cached, " ".join(notes) or "None"

        # Named items are looked up by name; planner filters would only hurt.
        filters = {} if referenced else dict(plan["metadata_filters"])
        search_query = str(plan["formulated_query"])
        if intent == "recommend" and self._allergy_terms():
            search_query += " excluding " + ", ".join(self._allergy_terms())
        documents, dropped = self._search_menu(search_query, filters, plan["k"])
        if intent == "recommend":
            before_allergy_filter = len(documents)
            documents = self._filter_allergy_documents(documents)
            if before_allergy_filter and not documents:
                notes.append(
                    "No recommended item matched the guest's allergy restrictions."
                )
        self._remember(documents)
        if dropped:
            notes.append(_RELAXED_NOTE.format(dropped=", ".join(dropped)))
        if not documents:
            notes.append(_NO_RESULTS_NOTE)
        return documents, " ".join(notes) or "None"

    # ------------------------------------------------------------------ #
    # Answering
    # ------------------------------------------------------------------ #
    @staticmethod
    def _answer_fallback(query: str) -> str:
        if _prefers_arabic(query):
            return "\u0639\u0630\u0631\u064b\u0627\u060c \u0623\u0648\u0627\u062c\u0647 \u0645\u0634\u0643\u0644\u0629 \u0628\u0633\u064a\u0637\u0629 \u0641\u064a \u0627\u0644\u062a\u062d\u0642\u0642 \u0645\u0646 \u0627\u0644\u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0622\u0646. \u0647\u0644 \u064a\u0645\u0643\u0646\u0643 \u0627\u0644\u0645\u062d\u0627\u0648\u0644\u0629 \u0645\u0631\u0629 \u0623\u062e\u0631\u0649 \u0628\u0639\u062f \u0642\u0644\u064a\u0644\u061f"
        return "I’m sorry, I’m having a little trouble checking the menu right now. Could you please ask me again in a moment?"

    @staticmethod
    def _recommendation_answer(query: str, context_note: str) -> str:
        """Keep recommendation text concise because items are rendered as cards."""
        if _prefers_arabic(query):
            return (
                "\u0647\u0630\u0647 \u0623\u0642\u0631\u0628 \u0627\u0644\u062e\u064a\u0627\u0631\u0627\u062a \u0644\u0637\u0644\u0628\u0643."
                if "closest matches" in context_note
                else "\u0647\u0630\u0647 \u0628\u0639\u0636 \u0627\u0644\u062e\u064a\u0627\u0631\u0627\u062a \u0627\u0644\u0645\u0646\u0627\u0633\u0628\u0629 \u0644\u0637\u0644\u0628\u0643."
            )
        return (
            "These are the closest matches for your request."
            if "closest matches" in context_note
            else "Here are a few options that match your request."
        )

    @staticmethod
    def _clean_answer(text: str) -> dict[str, object]:
        """Accept plain text; tolerate a model that still wraps it in JSON."""
        answer = text.strip()
        if answer.startswith("{") and answer.endswith("}"):
            try:
                parsed = json.loads(answer)
                if isinstance(parsed, dict) and isinstance(parsed.get("answer"), str):
                    answer = parsed["answer"].strip()
            except ValueError:
                pass
        if not answer:
            raise RuntimeError("The generated answer must be a non-empty string.")
        return {"answer": answer}

    @staticmethod
    def _order_by_answer(names: list[str], answer: str) -> tuple[str, ...]:
        """Order item names by where they appear in the answer.

        Retrieval order is not the order shown to the guest; later requests such
        as "tell me about the first 2" must follow what the guest actually saw.
        """
        unique = list(dict.fromkeys(names))
        answer_lower = answer.casefold()

        def position(entry: tuple[int, str]) -> int:
            index, name = entry
            found = answer_lower.find(name.casefold())
            return found if found >= 0 else len(answer_lower) + index

        return tuple(name for _, name in sorted(enumerate(unique), key=position))

    @staticmethod
    def _recommendations_in_answer(documents: list[dict], answer: str) -> list[dict]:
        """Show only cards whose official names the answer actually mentions."""
        answer_lower = answer.casefold()
        return [
            dict(document)
            for document in documents
            if isinstance(document.get("name"), str)
            and document["name"].strip().casefold() in answer_lower
        ]

    @staticmethod
    def _calorie_estimates(result: dict[str, object]) -> dict[str, object]:
        raw = result.get("estimates")
        if not isinstance(raw, list):
            raise RuntimeError("Calorie estimation response must contain estimates.")
        estimates: list[dict[str, object]] = []
        for entry in raw:
            if not isinstance(entry, dict):
                continue
            item_id = entry.get("id")
            calories = entry.get("calories")
            if item_id is None or isinstance(calories, bool):
                continue
            try:
                calories_value = int(calories)
            except (TypeError, ValueError):
                continue
            if calories_value > 0:
                estimates.append(
                    {"id": str(item_id), "calories": min(calories_value, 10000)}
                )
        return {"estimates": estimates}

    def _estimate_missing_calories(self, documents: list[dict]) -> list[dict]:
        """Estimate and persist calories before menu records reach answer generation."""
        candidates = [
            document
            for document in documents
            if document.get("id")
            and (not document.get("calories") or int(document.get("calories", 0)) <= 0)
            and any(
                document.get(field)
                for field in ("category", "description", "ingredients", "tags")
            )
        ]
        if not candidates:
            return documents

        metadata = [
            {
                "id": str(document["id"]),
                "name": document.get("name", ""),
                "category": document.get("category", ""),
                "description": document.get("description", ""),
                "ingredients": document.get("ingredients", []),
                "tags": document.get("tags", []),
            }
            for document in candidates
        ]
        schema = {
            "type": "object",
            "properties": {
                "estimates": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "id": {"type": "string"},
                            "calories": {
                                "type": "integer",
                                "minimum": 1,
                                "maximum": 10000,
                            },
                        },
                        "required": ["id", "calories"],
                        "additionalProperties": False,
                    },
                }
            },
            "required": ["estimates"],
            "additionalProperties": False,
        }
        try:
            result = self._create_json_result(
                [
                    {"role": "system", "content": CALORIE_ESTIMATION_SYSTEM_PROMPT},
                    {
                        "role": "user",
                        "content": CALORIE_ESTIMATION_USER_PROMPT.format(
                            menu_records=json.dumps(metadata, ensure_ascii=False)
                        ),
                    },
                ],
                "calorie estimation",
                schema,
                self._calorie_estimates,
                max_tokens=max(500, len(candidates) * 100),
                temperature=0.0,
            )
        except Exception as exc:
            logger.warning("Calorie estimation failed: %s", exc)
            return documents

        allowed_ids = {str(document["id"]) for document in candidates}
        estimates = {
            str(entry["id"]): int(entry["calories"])
            for entry in result["estimates"]
            if isinstance(entry, dict) and str(entry.get("id")) in allowed_ids
        }
        if not estimates:
            return documents

        for document in documents:
            item_id = str(document.get("id", ""))
            calories = estimates.get(item_id)
            if calories is None:
                continue
            document["calories"] = calories
            document["calories_estimation_method"] = "llm"
            try:
                client = create_supabase_client()
                client.table("menu_items").update(
                    {
                        "calories": calories,
                        "calories_estimation_method": "llm",
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                ).eq("id", item_id).execute()
            except Exception as exc:
                logger.warning(
                    "Unable to persist estimated calories for %s: %s", item_id, exc
                )
        return documents

    def _apply_order_changes(self, changes: list[OrderChange]) -> None:
        items = self.order["items"]
        for change in changes:
            name_key = _normalize_name(change["name"])
            matching_indices = [
                index
                for index, item in enumerate(items)
                if _normalize_name(item["name"]) == name_key
            ]
            action = change["action"]
            if action == "add":
                quantity = change["quantity"]
                if quantity is None:
                    continue
                existing = next(
                    (
                        item
                        for item in items
                        if _normalize_name(item["name"]) == name_key
                        and item["customizations"] == change["customizations"]
                    ),
                    None,
                )
                if existing is not None:
                    existing["quantity"] += quantity
                else:
                    items.append(
                        {
                            "name": change["name"],
                            "quantity": quantity,
                            "customizations": list(change["customizations"]),
                        }
                    )
            elif action == "set_quantity" and matching_indices:
                quantity = change["quantity"]
                if quantity is not None:
                    items[matching_indices[-1]]["quantity"] = quantity
            elif action == "remove":
                items[:] = [
                    item for item in items if _normalize_name(item["name"]) != name_key
                ]
            elif action == "set_customizations" and matching_indices:
                items[matching_indices[-1]]["customizations"] = list(
                    change["customizations"]
                )

    def _validate_order_changes(self, changes: list[OrderChange]) -> list[OrderChange]:
        """Require unambiguous menu item matches and menu-supported customizations."""
        validated: list[OrderChange] = []
        for change in changes:
            docs = self._lookup_cached([change["name"]])
            if docs is None:
                try:
                    docs, _ = self._search_menu(change["name"], {}, 5)
                except Exception as exc:
                    logger.warning("Menu validation failed for order item: %s", exc)
                    continue
            key = _normalize_name(change["name"])
            matches = [d for d in docs if _normalize_name(d.get("name") or "") == key]
            if not matches:
                matches = [
                    d for d in docs
                    if _normalize_name(d.get("name") or "") == key + "s"
                ]
            if len(matches) != 1:
                continue
            document = matches[0]
            options = []
            for requested in change["customizations"]:
                option = _menu_option(document.get("customizations") or [], requested)
                if option is None:
                    break
                options.append(option)
            if len(options) != len(change["customizations"]):
                continue
            self._remember([document])
            validated.append({
                **change, "name": document["name"], "customizations": options
            })
        return validated

    def _resolve_vague_order_reference(
        self, query: str, changes: list[OrderChange]
    ) -> list[OrderChange]:
        if not re.search(r"\b(?:that one|the one|it)\b", query, re.IGNORECASE):
            return changes
        if not self.history.entries:
            return changes
        query_key = _normalize_name(query)
        known_names = [item["name"] for item in self.order["items"]] + [
            name for entry in self.history.entries for name in entry.menu_items
        ]
        if any(
            _normalize_name(name) in query_key
            for name in known_names
            if _normalize_name(name)
        ):
            return changes
        recent_items = list(dict.fromkeys(self.history.entries[-1].menu_items))
        if len(recent_items) != 1:
            return changes
        return [{**change, "name": recent_items[0]} for change in changes]

    @staticmethod
    def _order_confirmation(items: list[OrderItem], query: str) -> str:
        summary = "; ".join(
            f"{item['quantity']} × {item['name']}"
            + (
                f" ({', '.join(item['customizations'])})"
                if item["customizations"]
                else ""
            )
            for item in items
        )
        if _prefers_arabic(query):
            return f"تم تأكيد طلبك: {summary}."
        return f"Your order is confirmed: {summary}."

    def chat(self, query: str) -> str:
        """Plan the turn, retrieve only if needed, and generate the answer."""
        if not isinstance(query, str) or not query.strip():
            raise ValueError("The user query must not be empty.")
        self.last_intent = None
        self.last_formulated_query = None
        self.last_retrieved_count = 0
        self.last_recommendations = []
        self.last_plan = {}

        try:
            plan = self.formulate_query(query)
        except groq.RateLimitError:
            raise
        except (groq.APIError, RuntimeError) as exc:
            if isinstance(exc, groq.APIError) and self.raise_api_errors:
                raise
            logger.warning(
                "Query planning failed (%s: %s); searching with the raw message.",
                type(exc).__name__,
                exc,
            )
            plan = self._formulation_fallback(query)
        self.last_intent = str(plan["intent"])
        self.last_formulated_query = str(plan["formulated_query"])
        profile_changed = self._update_allergies(plan)
        profile_changed = (
            self._apply_preference_updates(plan.get("preference_updates"))
            or profile_changed
        )
        if profile_changed:
            self._persist_customer_memory()
        logger.debug("Plan: %s", plan)

        order_action_value = plan.get("order_action")
        order_action = (
            order_action_value if isinstance(order_action_value, str) else "none"
        )
        order_changes = _clean_order_changes(plan.get("order_changes")) or []
        order_changes = self._resolve_vague_order_reference(query, order_changes)
        order_changes = _normalize_implicit_add_quantity(query, order_changes)
        if order_action in {"update", "submit"} and order_changes:
            validated = self._validate_order_changes(order_changes)
            if len(validated) != len(order_changes):
                self.last_plan = {**plan, "order_changes": [], "order_action": "none"}
                self.last_retrieval_skipped = False
                answer = (
                    "لم أتمكن من التحقق من الصنف أو التعديل، فبقي طلبك كما هو. هل يمكنك توضيح اختيارك؟"
                    if _prefers_arabic(query) else
                    "I couldn't verify the item or customization, so I left your order "
                    "unchanged. Could you confirm the item and any options?"
                )
                self.history.add(query, answer, formulated_query=self.last_formulated_query)
                self.persist_conversation()
                return answer
            order_changes = validated
        if order_changes:
            plan = dict(plan)
            plan["order_changes"] = order_changes
            referenced_items = list(
                dict.fromkeys(change["name"] for change in order_changes)
            )
            plan["referenced_items"] = referenced_items
            plan["formulated_query"] = ", ".join(referenced_items)
            self.last_formulated_query = str(plan["formulated_query"])
        self.last_plan = dict(plan)
        if order_action == "update":
            self._apply_order_changes(order_changes)
            self.order["status"] = "draft"
        elif order_action == "submit":
            self._apply_order_changes(order_changes)
            current_items = list(self.order["items"])
            if current_items:
                if self.user_id:
                    self.order_id = self.order_saver(self.user_id, current_items)
                else:
                    self.order["status"] = "draft"
                    answer = "I can prepare that order, but I need your customer account to submit it."
                    self.history.add(
                        query, answer, formulated_query=self.last_formulated_query
                    )
                    self.persist_conversation()
                    return answer
                self.order["status"] = "sent"
                self.last_retrieval_skipped = True
                answer = self._order_confirmation(current_items, query)
                self.history.add(
                    query,
                    answer,
                    formulated_query=self.last_formulated_query,
                )
                self.persist_conversation()
                return answer

        documents, context_note = self._gather_documents(plan)
        if self.last_intent == "recommend" and plan.get("preference_updates"):
            context_note = (
                "If the guest only corrects a preference without requesting suggestions, "
                "acknowledge the correction in one sentence and stop. Do not discuss "
                "menu availability or search results in that case. Otherwise: " + context_note
            )
        documents = self._estimate_missing_calories(documents)
        if order_action == "submit":
            context_note = (
                "There is no active order to submit. Ask the guest what they "
                "would like to order; do not claim an order was placed."
            )
        self.last_retrieved_count = len(documents)
        self.last_recommendations = (
            [dict(document) for document in documents]
            if self.last_intent == "recommend"
            else []
        )
        logger.debug(
            "Intent=%s retrieval_skipped=%s docs=%d note=%s",
            self.last_intent,
            self.last_retrieval_skipped,
            len(documents),
            context_note,
        )

        try:
            answer_result = self.generate_answer(
                query=query,
                formulated_query=plan,
                retrieved_documents=documents,
                context_note=context_note,
            )
        except groq.RateLimitError:
            raise
        except (groq.APIError, RuntimeError) as exc:
            if isinstance(exc, groq.APIError) and self.raise_api_errors:
                raise
            logger.warning(
                "Answer generation failed (%s: %s); returning a retry message.",
                type(exc).__name__,
                exc,
            )
            answer_result = {"answer": self._answer_fallback(query)}

        answer = str(answer_result["answer"])
        if self.last_intent == "recommend":
            self.last_recommendations = self._recommendations_in_answer(
                documents, answer
            )
        item_names = [
            doc["name"].strip()
            for doc in documents
            if isinstance(doc, dict)
            and isinstance(doc.get("name"), str)
            and doc["name"].strip()
        ]
        self.history.add(
            query,
            answer,
            self._order_by_answer(item_names, answer),
            formulated_query=self.last_formulated_query,
        )
        self.persist_conversation()
        return answer

    def collect_evaluation_actuals(self, case: Mapping[str, Any]) -> dict[str, Any]:
        """Run one benchmark case and return observed evaluation values only."""
        self.history = ChatHistory()
        for turn in case.get("conversation_history", []):
            if not isinstance(turn, Mapping):
                continue
            user = turn.get("user")
            assistant = turn.get("assistant")
            if isinstance(user, str) and isinstance(assistant, str):
                menu_items = turn.get("menu_items", [])
                self.history.add(
                    user,
                    assistant,
                    tuple(item for item in menu_items if isinstance(item, str))
                    if isinstance(menu_items, list)
                    else (),
                )

        order = case.get("current_order", {})
        self.order = {
            "status": order.get("status", "draft") if isinstance(order, Mapping) else "draft",
            "items": [dict(item) for item in order.get("items", [])]
            if isinstance(order, Mapping) and isinstance(order.get("items"), list)
            else [],
        }
        profile = case.get("user_profile", {})
        self.user_profile = {
            "allergies": list(profile.get("allergies", []))
            if isinstance(profile, Mapping) and isinstance(profile.get("allergies"), list)
            else [],
            "allergies_confirmed": bool(profile.get("allergies_confirmed", False))
            if isinstance(profile, Mapping)
            else False,
        }
        self.order_id = None
        answer = self.chat(str(case.get("user_message", "")))
        plan = self.last_plan
        answer_points = [
            line.strip(" -*\t")
            for line in answer.splitlines()
            if line.strip().startswith(("-", "*", "•"))
        ]
        planner_fields = {
            key: plan.get(key)
            for key in ("intent", "order_action", "order_changes", "referenced_items", "metadata_filters", "formulated_query")
        }
        return {
            "actual_intent": plan.get("intent"),
            "actual_order_action": plan.get("order_action"),
            "actual_order_changes": plan.get("order_changes", []),
            "actual_referenced_items": plan.get("referenced_items", []),
            "actual_metadata_filters": plan.get("metadata_filters", {}),
            "actual_query_focus": plan.get("formulated_query"),
            "actual_answer_points": answer_points,
            "actual_retrieval": "skip" if self.last_retrieval_skipped else "menu_lookup",
            "actual_planner_fields": planner_fields,
            "actual_answer": answer,
            "actual_order": dict(self.order),
            "actual_retrieved_count": self.last_retrieved_count,
            "actual_recommendations": [dict(item) for item in self.last_recommendations],
        }

    def generate_answer(
        self,
        query: str,
        formulated_query: dict[str, object] | str,
        retrieved_documents: object,
        context_note: str = "None",
    ) -> dict[str, object]:
        """Generate a grounded plain-text answer from the plan and records.

        Returns {"answer": str}. The reply is requested as plain text (not JSON):
        a one-field JSON wrapper only added failure modes (escaping, truncation).
        """
        if not isinstance(query, str) or not query.strip():
            raise ValueError("The user query must not be empty.")
        if retrieved_documents is None:
            raise ValueError("The retrieved documents must not be None.")

        if isinstance(formulated_query, str):
            intent = _DEFAULT_INTENT
            formulated_query_text = formulated_query
        else:
            intent = str(formulated_query.get("intent", _DEFAULT_INTENT))
            formulated_query_text = json.dumps(
                formulated_query, ensure_ascii=False, sort_keys=True
            )

        if isinstance(retrieved_documents, str):
            retrieved_documents_text = retrieved_documents
        else:
            retrieved_documents_text = json.dumps(
                retrieved_documents, ensure_ascii=False, default=str
            )

        messages = [
            {"role": "system", "content": GENERATE_ANSWER_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": GENERATE_ANSWER_USER_PROMPT.format(
                    conversation_history=self._format_history(),
                    user_query=query,
                    intent=intent,
                    formulated_query=formulated_query_text,
                    context_note=context_note or "None",
                    current_order=json.dumps(self.order, ensure_ascii=False),
                    user_profile=json.dumps(self.user_profile, ensure_ascii=False),
                    retrieved_documents=retrieved_documents_text,
                ),
            },
        ]
        return self._request_with_retry(
            messages,
            "answer generation",
            parse=self._clean_answer,
            max_tokens=settings.groq_answer_max_tokens,
            temperature=settings.groq_answer_temperature,
            response_format=None,
            reasoning_effort=getattr(settings, "groq_answer_reasoning_effort", None)
            or settings.groq_reasoning_effort,
        )
