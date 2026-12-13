"""Groq-backed chatbot for Dine Agent."""

import json
import logging
import math
import re
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Callable

import groq
from groq import Groq

from src.config.settings import settings
from src.services.supabase.indexing import update_menu_item_calories
from src.services.supabase.retrieval import retrieve_menu
from src.services.chat.prompts import (
    FORMULATE_QUERY_SYSTEM_PROMPT,
    FORMULATE_QUERY_USER_PROMPT,
    GENERATE_ANSWER_SYSTEM_PROMPT,
    GENERATE_ANSWER_USER_PROMPT,
    MENU_METADATA_SCHEMA,
)

logger = logging.getLogger(__name__)
# Retrying a deterministic schema validation error only doubles latency.  The
# answer call still has a single bounded retry for transient API failures.
_MAX_JSON_ATTEMPTS = 2
_STRICT_JSON_MODELS = {"openai/gpt-oss-20b", "openai/gpt-oss-120b"}
_METADATA_SCHEMA = json.loads(MENU_METADATA_SCHEMA)
_SUPPORTED_CATEGORIES = set(_METADATA_SCHEMA["category"]["allowed_values"])
_METADATA_FILTER_FIELDS = set(_METADATA_SCHEMA)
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
        # Text mode can occasionally add a short sentence before/after the
        # object despite the prompt. Parse the JSON object itself, then apply
        # the strict application validator below.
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
            raise RuntimeError(f"Groq returned invalid JSON for {purpose}.") from nested_exc
    if not isinstance(result, dict):
        raise RuntimeError(f"Groq returned an invalid JSON object for {purpose}.")
    return result


def _reject_nonstandard_json_constant(value: str) -> None:
    raise ValueError(f"{value} is not a valid JSON value.")


def _nullable_schema(schema: dict[str, object]) -> dict[str, object]:
    return {"anyOf": [schema, {"type": "null"}]}


def _query_response_schema() -> dict[str, object]:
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
        "price_estimation_method": _nullable_schema(
            {"type": "string", "enum": ["provided"]}
        ),
        "calories_estimation_method": _nullable_schema(
            {"type": "string", "enum": ["provided", "estimated"]}
        ),
        "tags": _nullable_schema({"type": "array", "items": {"type": "string"}}),
    }
    return {
        "type": "object",
        "properties": {
            "formulated_query": {"type": "string"},
            "metadata_filters": {
                "type": "object",
                "properties": metadata_properties,
                "required": list(metadata_properties),
                "additionalProperties": False,
            },
            "k": _nullable_schema({"type": "integer"}),
        },
        "required": ["formulated_query", "metadata_filters", "k"],
        "additionalProperties": False,
    }


def _answer_response_schema() -> dict[str, object]:
    return {
        "type": "object",
        "properties": {
            "answer": {"type": "string"},
            "estimated_calories": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "food_item_id": {"type": "string"},
                        "estimated_calories": {"type": "number"},
                    },
                    "required": ["food_item_id", "estimated_calories"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["answer", "estimated_calories"],
        "additionalProperties": False,
    }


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


@dataclass(frozen=True)
class ChatHistoryEntry:
    """One completed user query and chatbot answer."""

    user_query: str
    answer: str
    created_at: datetime
    menu_items: tuple[str, ...] = ()
    formulated_query: str | None = None


@dataclass
class ChatHistory:
    """Recent completed chats used for follow-up context."""

    entries: deque[ChatHistoryEntry] = field(
        default_factory=lambda: deque(maxlen=6)
    )

    def add(
        self,
        user_query: str,
        answer: str,
        menu_items: tuple[str, ...] = (),
        formulated_query: str | None = None,
    ) -> None:
        self.entries.append(
            ChatHistoryEntry(
                user_query=user_query,
                answer=answer,
                created_at=datetime.now(timezone.utc),
                menu_items=menu_items,
                formulated_query=formulated_query,
            )
        )


class Chatbot:
    """Chatbot that formulates retrieval queries and generates answers."""

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        client: Groq | None = None,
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
        self.history = ChatHistory()
        self.last_formulated_query: str | None = None
        self.last_retrieved_count = 0

    def _create_json_result(
        self,
        messages: list[dict[str, str]],
        purpose: str,
        response_schema: dict[str, object],
        validator: Callable[[dict[str, object]], dict[str, object]],
        max_tokens: int,
        temperature: float,
        text_json: bool = False,
    ) -> dict[str, object]:
        """Request, parse, and validate a JSON response with one bounded retry."""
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

        request_messages = list(messages)
        last_error: groq.APIError | RuntimeError | None = None
        for attempt in range(1, _MAX_JSON_ATTEMPTS + 1):
            try:
                request_kwargs = {
                    "model": self.model,
                    "messages": request_messages,
                    "temperature": temperature,
                    "top_p": 1.0,
                    "max_tokens": max_tokens,
                }
                if response_format is not None:
                    request_kwargs["response_format"] = response_format
                completion = self.client.chat.completions.create(
                    **request_kwargs,
                )
                if not completion.choices:
                    raise RuntimeError("Groq returned no chat choices.")

                response_text = completion.choices[0].message.content
                if response_text is None:
                    raise RuntimeError(f"Groq returned an empty response for {purpose}.")
                return validator(_parse_json_object(response_text, purpose))
            except groq.APIError as exc:
                last_error = exc
                if not _is_retryable_api_error(exc):
                    self._log_json_failure(purpose, attempt, exc)
                    raise
                self._log_json_failure(purpose, attempt, exc)
            except RuntimeError as exc:
                last_error = exc
                logger.warning(
                    "Groq %s attempt %d/%d returned an unusable response (%s).",
                    purpose,
                    attempt,
                    _MAX_JSON_ATTEMPTS,
                    type(exc).__name__,
                )

            if attempt < _MAX_JSON_ATTEMPTS:
                request_messages.append(
                    {
                        "role": "user",
                        "content": (
                            "Your previous response was empty, malformed, or did not "
                            "match the required JSON structure. Return a corrected "
                            "response as only the required JSON object."
                        ),
                    }
                )

        if last_error is None:
            raise RuntimeError(f"Groq failed to return JSON for {purpose}.")
        raise last_error

    @staticmethod
    def _log_json_failure(
        purpose: str, attempt: int, error: groq.APIError
    ) -> None:
        body = getattr(error, "body", None)
        details = body.get("error") if isinstance(body, dict) else None
        code = details.get("code") if isinstance(details, dict) else None
        message = details.get("message") if isinstance(details, dict) else None
        logger.warning(
            "Groq %s attempt %d/%d failed (%s, status=%s, code=%s, message=%s).",
            purpose,
            attempt,
            _MAX_JSON_ATTEMPTS,
            type(error).__name__,
            getattr(error, "status_code", None),
            code,
            message,
        )

    @staticmethod
    def _validate_query_result(result: dict[str, object]) -> dict[str, object]:
        expected = {"formulated_query", "metadata_filters", "k"}
        if set(result) != expected:
            raise RuntimeError("Groq returned an invalid query formulation structure.")

        formulated_query = result["formulated_query"]
        if not isinstance(formulated_query, str) or not formulated_query.strip():
            raise RuntimeError("The formulated query must be a non-empty string.")

        filters = result["metadata_filters"]
        if not isinstance(filters, dict):
            raise RuntimeError("The metadata filters must be an object.")
        if set(filters) - _METADATA_FILTER_FIELDS:
            raise RuntimeError("Groq returned unsupported metadata filter fields.")

        category = filters.get("category")
        if category is not None and (
            not isinstance(category, str) or category not in _SUPPORTED_CATEGORIES
        ):
            raise RuntimeError("Groq returned an unsupported menu category.")
        for key in ("price_estimation_method", "calories_estimation_method"):
            value = filters.get(key)
            allowed_values = _METADATA_SCHEMA[key]["allowed_values"]
            if value is not None and value not in allowed_values:
                raise RuntimeError(f"Groq returned an unsupported {key} value.")
        if "popular" in filters and filters["popular"] is not None and not isinstance(
            filters["popular"], bool
        ):
            raise RuntimeError("The popular filter must be a boolean.")

        for key in (
            "price",
            "min_price",
            "max_price",
            "min_calories",
            "max_calories",
        ):
            value = filters.get(key)
            if value is not None and (
                isinstance(value, bool)
                or not isinstance(value, (int, float))
                or not math.isfinite(value)
                or value < 0
            ):
                raise RuntimeError(f"The {key} filter must be a non-negative number.")
        if filters.get("price") is not None and (
            filters.get("min_price") is not None
            or filters.get("max_price") is not None
        ):
            raise RuntimeError("The exact price cannot be combined with a price range.")
        if (
            filters.get("min_price") is not None
            and filters.get("max_price") is not None
            and filters["min_price"] > filters["max_price"]
        ):
            raise RuntimeError("The price range is invalid.")
        if (
            filters.get("min_calories") is not None
            and filters.get("max_calories") is not None
            and filters["min_calories"] > filters["max_calories"]
        ):
            raise RuntimeError("The calorie range is invalid.")

        tags = filters.get("tags")
        if tags is not None and (
            not isinstance(tags, list)
            or not all(isinstance(tag, str) and tag.strip() for tag in tags)
        ):
            raise RuntimeError("The tags filter must be an array of non-empty strings.")

        k = result["k"]
        if k is not None and (
            isinstance(k, bool) or not isinstance(k, int) or k <= 0
        ):
            raise RuntimeError("The result count must be a positive integer or null.")
        result["formulated_query"] = formulated_query.strip()
        result["metadata_filters"] = {
            key: value for key, value in filters.items() if value is not None
        }
        return result

    @staticmethod
    def _validate_answer_result(result: dict[str, object]) -> dict[str, object]:
        if set(result) != {"answer", "estimated_calories"}:
            raise RuntimeError("Groq returned an invalid answer structure.")
        answer = result["answer"]
        if not isinstance(answer, str) or not answer.strip():
            raise RuntimeError("The generated answer must be a non-empty string.")
        estimates = result["estimated_calories"]
        if not isinstance(estimates, list):
            raise RuntimeError("Estimated calories must be an array.")

        for estimate in estimates:
            if not isinstance(estimate, dict):
                raise RuntimeError("Each calorie estimate must be an object.")
            if set(estimate) != {"food_item_id", "estimated_calories"}:
                raise RuntimeError("Groq returned an invalid calorie estimate.")
            food_item_id = estimate["food_item_id"]
            if not isinstance(food_item_id, str) or not food_item_id.strip():
                raise RuntimeError("The food item ID must be a non-empty string.")
            calorie_value = estimate["estimated_calories"]
            if (
                isinstance(calorie_value, bool)
                or not isinstance(calorie_value, (int, float))
                or not math.isfinite(calorie_value)
                or calorie_value < 0
            ):
                raise RuntimeError("The estimated calories must be non-negative.")
        result["answer"] = answer.strip()
        return result

    @staticmethod
    def _formulation_fallback(query: str) -> dict[str, object]:
        """Use the unfiltered user text rather than fail the entire chat turn."""
        return {
            "formulated_query": query.strip(),
            "metadata_filters": {},
            "k": None,
        }

    @staticmethod
    def _answer_fallback(query: str) -> str:
        arabic_characters = sum(
            "\u0600" <= character <= "\u06ff" for character in query
        )
        latin_characters = sum(
            character.isascii() and character.isalpha() for character in query
        )
        if arabic_characters > latin_characters:
            return "عذرًا، لم أتمكن من إعداد إجابة موثوقة الآن. يرجى المحاولة مرة أخرى."
        return "Sorry, I couldn't prepare a reliable answer just now. Please try again."

    def _format_history(self) -> str:
        if not self.history.entries:
            return "No previous conversation."
        # Keep the prompt bounded and provide the context needed for follow-up
        # references without replaying the entire session.
        chronological_entries = list(self.history.entries)[-3:]
        formatted_entries = []
        for entry in chronological_entries:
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
                    f"Ranked menu items retrieved for that turn:\n{ranked_items}"
                )
        return "\n".join(formatted_entries)

    def formulate_query(self, query: str) -> dict[str, object]:
        """Turn a customer's question into a structured retrieval query."""
        if not isinstance(query, str) or not query.strip():
            raise ValueError("The user query must not be empty.")

        return self._create_json_result(
            messages=[
                {"role": "system", "content": FORMULATE_QUERY_SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": FORMULATE_QUERY_USER_PROMPT.format(
                        conversation_history=self._format_history(),
                        user_query=query,
                    ),
                },
            ],
            purpose="query formulation",
            response_schema=_query_response_schema(),
            validator=self._validate_query_result,
            max_tokens=400,
            temperature=0.1,
            text_json=True,
        )

    def chat(self, query: str) -> str:
        """Formulate, retrieve, answer, and persist calorie estimates for a query."""
        if not isinstance(query, str) or not query.strip():
            raise ValueError("The user query must not be empty.")
        self.last_formulated_query = None
        self.last_retrieved_count = 0
        try:
            # Every intent, follow-up, preference, and reference is resolved by
            # the AI planner from the conversation history.
            formulated_query = self.formulate_query(query)
        except (groq.APIError, RuntimeError) as exc:
            logger.warning(
                "Query formulation failed (%s); continuing with an unfiltered query.",
                type(exc).__name__,
            )
            formulated_query = self._formulation_fallback(query)
        self.last_formulated_query = str(formulated_query["formulated_query"])
        retrieved = retrieve_menu(
            query=self.last_formulated_query,
            filters=formulated_query["metadata_filters"],
            k=formulated_query["k"],
        )
        retrieved_documents = retrieved["results"]
        self.last_retrieved_count = len(retrieved_documents)
        try:
            answer_result = self.generate_answer(
                query=query,
                formulated_query=formulated_query,
                retrieved_documents=retrieved_documents,
            )
        except (groq.APIError, RuntimeError) as exc:
            logger.warning(
                "Answer generation failed (%s); returning a retry message.",
                type(exc).__name__,
            )
            answer_result = {
                "answer": self._answer_fallback(query),
                "estimated_calories": [],
            }

        foods_by_id = {
            str(food["id"]): food
            for food in retrieved_documents
            if food.get("id") is not None
        }
        updated_ids: set[str] = set()
        for estimate in answer_result["estimated_calories"]:
            food_id = estimate["food_item_id"]
            food = foods_by_id.get(food_id)
            if food is None or food_id in updated_ids:
                continue

            existing_calories = food.get("calories")
            if isinstance(existing_calories, (int, float)) and not isinstance(
                existing_calories, bool
            ) and existing_calories > 0:
                continue

            estimated_calories = estimate["estimated_calories"]
            if (
                isinstance(estimated_calories, bool)
                or not isinstance(estimated_calories, (int, float))
                or not math.isfinite(estimated_calories)
                or estimated_calories < 0
            ):
                raise RuntimeError(
                    f"Invalid calorie estimate for menu item {food_id}."
                )
            updated = update_menu_item_calories(
                food_item_id=food_id,
                calories=round(estimated_calories),
                estimation_method="estimated",
            )
            if not updated:
                raise RuntimeError(
                    f"Could not update calories for menu item {food_id}."
                )
            updated_ids.add(food_id)

        answer = answer_result["answer"]
        retrieved_menu_items = tuple(
            str(food["name"]).strip()
            for food in retrieved_documents
            if isinstance(food, dict)
            and isinstance(food.get("name"), str)
            and food["name"].strip()
        )
        # The vector result order is not necessarily the order shown in the
        # answer. Preserve the answer's numbered/recommended order for later
        # requests such as "tell me about the first 2".
        answer_lower = answer.lower()
        menu_items = tuple(
            sorted(
                retrieved_menu_items,
                key=lambda name: (
                    answer_lower.find(name.lower())
                    if name.lower() in answer_lower
                    else len(answer_lower) + retrieved_menu_items.index(name)
                ),
            )
        )
        self.history.add(
            query,
            answer,
            menu_items,
            formulated_query=self.last_formulated_query,
        )
        return answer

    def generate_answer(
        self,
        query: str,
        formulated_query: dict[str, object] | str,
        retrieved_documents: object,
    ) -> dict[str, object]:
        """Generate a grounded, structured answer from retrieval results."""
        if not isinstance(query, str) or not query.strip():
            raise ValueError("The user query must not be empty.")
        if retrieved_documents is None:
            raise ValueError("The retrieved documents must not be None.")

        if isinstance(formulated_query, str):
            formulated_query_text = formulated_query
        else:
            formulated_query_text = json.dumps(
                formulated_query,
                ensure_ascii=False,
                sort_keys=True,
            )

        if isinstance(retrieved_documents, str):
            retrieved_documents_text = retrieved_documents
        else:
            retrieved_documents_text = json.dumps(
                retrieved_documents,
                ensure_ascii=False,
                default=str,
            )

        return self._create_json_result(
            messages=[
                {"role": "system", "content": GENERATE_ANSWER_SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": GENERATE_ANSWER_USER_PROMPT.format(
                        conversation_history=self._format_history(),
                        user_query=query,
                        formulated_query=formulated_query_text,
                        retrieved_documents=retrieved_documents_text,
                    ),
                },
            ],
            purpose="answer generation",
            response_schema=_answer_response_schema(),
            validator=self._validate_answer_result,
            max_tokens=800,
            temperature=0.3,
            text_json=True,
        )
