"""Run the Celia chatbot against the judge ground-truth set.

Run from the backend directory with:
    py evaluate_agent.py

Match actual outputs to ground truth by version and case ID.
The runner calls the configured Groq model and the configured menu retrieval
service; it does not fabricate model outputs or replace retrieval with fixtures.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import traceback
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent
ROOT_DIR = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

DATA_DIR = BACKEND_DIR / "data" / "celia_evaluation"
DEFAULT_CASES = DATA_DIR / "groundtruth" / "evaluation_groundtruth.json"
DEFAULT_OUTPUT_DIR = DATA_DIR / "runs"


def _json_default(value: Any) -> str:
    """Keep unexpected SDK values serializable in the run artifact."""
    if hasattr(value, "model_dump"):
        return value.model_dump()
    if hasattr(value, "dict"):
        return value.dict()
    return repr(value)


def _new_chatbot(case: dict[str, Any], api_keys: list[tuple[int, str]]) -> Chatbot:
    """Create an isolated bot and restore the test's supplied conversation state."""
    import groq
    from groq import Groq

    from src.dtos.chat_history import ChatHistory
    from src.services.chat.chatbot import Chatbot

    observed: dict[str, Any] = {
        "plan": None,
        "retrieved_documents": None,
        "context_note": None,
        "unrecovered_api_errors": [],
    }

    class EvaluationChatbot(Chatbot):
        """Capture the chatbot plan and retrieval using normal method overrides."""

        def __init__(self) -> None:
            super().__init__(
                api_key=api_keys[0][1],
                user_id=None,
                session_id=f"evaluation-{case['id']}",
            )
            self._evaluation_observed = observed
            self._evaluation_clients: list[Any | None] = [
                self.client,
                *([None] * (len(api_keys) - 1)),
            ]
            self._evaluation_active_key = 0

        def _complete(
            self,
            messages: list[dict[str, str]],
            max_tokens: int,
            temperature: float,
            response_format: dict[str, object] | None,
            reasoning_effort: str | None,
        ) -> str:
            stage = (
                "planning"
                if "planning step" in messages[0].get("content", "").casefold()
                else "answer"
            )
            attempted_failures: list[dict[str, Any]] = []
            last_error: groq.APIError | None = None
            for key_index in range(self._evaluation_active_key, len(api_keys)):
                slot, key = api_keys[key_index]
                if key_index > self._evaluation_active_key:
                    client = self._evaluation_clients[key_index]
                    if client is None:
                        client = Groq(api_key=key)
                        self._evaluation_clients[key_index] = client
                    self.client = client
                try:
                    response = super()._complete(
                        messages,
                        max_tokens,
                        temperature,
                        response_format,
                        reasoning_effort,
                    )
                except groq.APIError as exc:
                    last_error = exc
                    failure = {
                        "key_slot": slot,
                        "type": type(exc).__name__,
                        "status": getattr(exc, "status_code", None),
                    }
                    attempted_failures.append(failure)
                    if not _should_fail_over(exc) or key_index == len(api_keys) - 1:
                        observed["unrecovered_api_errors"].append(
                            {"stage": stage, "failures": attempted_failures}
                        )
                        self._evaluation_active_key = key_index
                        raise
                    continue

                self._evaluation_active_key = key_index
                return response
            assert last_error is not None
            raise last_error

        def formulate_query(self, query: str) -> dict[str, object]:
            plan = super().formulate_query(query)
            observed["plan"] = dict(plan)
            return plan

        def _gather_documents(
            self, plan: dict[str, object]
        ) -> tuple[list[dict], str]:
            documents, note = super()._gather_documents(plan)
            observed["retrieved_documents"] = documents
            observed["context_note"] = note
            return documents, note

    bot = EvaluationChatbot()

    profile = case.get("user_profile")
    if isinstance(profile, dict):
        bot.user_profile.update(profile)

    order = case.get("current_order")
    if isinstance(order, dict):
        bot.order = {
            "status": order.get("status", "draft"),
            "items": [dict(item) for item in order.get("items", [])],
        }

    history = ChatHistory()
    for turn in case.get("conversation", []):
        if not isinstance(turn, dict):
            continue
        user = turn.get("user")
        assistant = turn.get("assistant")
        if isinstance(user, str) and isinstance(assistant, str):
            menu_items = turn.get("menu_items", [])
            history.add(
                user,
                assistant,
                tuple(item for item in menu_items if isinstance(item, str))
                if isinstance(menu_items, list)
                else (),
                turn.get("formulated_query")
                if isinstance(turn.get("formulated_query"), str)
                else None,
            )
    bot.history = history
    bot._evaluation_observed = observed
    return bot


def _should_fail_over(error: Any) -> bool:
    """Try the second key for auth, quota, connection, and provider errors."""
    import groq

    if isinstance(
        error,
        (groq.APIConnectionError, groq.RateLimitError, groq.InternalServerError),
    ):
        return True
    status = getattr(error, "status_code", None)
    return status in {401, 403, 408, 429} or (
        isinstance(status, int) and status >= 500
    )


def _menu_evidence(documents: list[dict] | None) -> list[dict] | None:
    """Keep menu facts used to judge the answer, in retrieval order."""
    if documents is None:
        return None
    fields = ("name", "category", "description", "price", "calories",
              "ingredients", "tags", "popular", "customizations")
    return [{key: item[key] for key in fields if key in item} for item in documents]


def _run_case(
    case: dict[str, Any], api_keys: list[tuple[int, str]]
) -> tuple[dict[str, Any], bool]:
    bot = _new_chatbot(case, api_keys)
    observed = bot._evaluation_observed

    before_order = json.loads(json.dumps(bot.order, ensure_ascii=False))
    before_profile = json.loads(json.dumps(bot.user_profile, ensure_ascii=False, default=_json_default))
    user_message = case["user_message"]
    try:
        answer = bot.chat(user_message)
        error = None
    except Exception as exc:  # Save failures too, so a run remains auditable.
        answer = None
        error = {
            "type": type(exc).__name__,
            "message": str(exc),
            "traceback": traceback.format_exc(),
        }
    if error is None and observed["unrecovered_api_errors"]:
        error = {
            "type": "GroqRequestFailed",
            "message": "One or more chatbot stages failed with all configured API keys.",
        }

    return {
        "case_id": case.get("id"),
        "actual": {
            "plan": observed["plan"],
            "formulated_query": bot.last_formulated_query,
            "retrieval_skipped": bot.last_retrieval_skipped,
            "retrieved_documents": _menu_evidence(observed["retrieved_documents"]),
            "context_note": observed["context_note"],
            "assistant_response": answer,
            "order_before": before_order,
            "order_after": bot.order,
            "profile_before": before_profile,
            "profile_after": bot.user_profile,
            "error": error,
        },
    }, bot._evaluation_active_key > 0


def _write_results(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = path.with_suffix(path.suffix + ".tmp")
    temporary_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, default=_json_default) + "\n",
        encoding="utf-8",
    )
    temporary_path.replace(path)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, default=DEFAULT_CASES, help="Ground-truth JSON path")
    parser.add_argument("--output", type=Path, help="Output JSON path; defaults to a timestamped file in data/celia_evaluation/runs")
    parser.add_argument("--case-id", action="append", help="Run only this case ID; may be repeated")
    parser.add_argument("--limit", type=int, help="Run only the first N selected cases")
    args = parser.parse_args()

    from src.config.settings import settings

    api_keys = [
        (slot, value)
        for slot, value in (
            (1, settings.groq_api_key.strip()),
            (2, os.getenv("GROQ_API_KEY2", "").strip()),
        )
        if value
    ]
    if not api_keys:
        parser.error("Set GROQ_API_KEY or GROQ_API_KEY2 in the backend environment.")

    dataset = json.loads(args.cases.read_text(encoding="utf-8"))
    cases = dataset["cases"]
    if args.case_id:
        selected = set(args.case_id)
        cases = [case for case in cases if case.get("id") in selected]
        missing = selected - {case.get("id") for case in cases}
        if missing:
            parser.error("Unknown case ID(s): " + ", ".join(sorted(missing)))
    if args.limit is not None:
        if args.limit < 1:
            parser.error("--limit must be at least 1")
        cases = cases[: args.limit]
    if not cases:
        parser.error("No evaluation cases selected")

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    output_path = args.output or DEFAULT_OUTPUT_DIR / f"celia_evaluation_{timestamp}.json"
    payload: dict[str, Any] = {
        "model": settings.groq_model,
        "ground_truth": dataset.get("version"),
        "case_count": len(cases),
        "results": [],
    }
    _write_results(output_path, payload)
    print(f"Running {len(cases)} case(s) with model {settings.groq_model}")
    print(f"Saving chatbot outputs to {output_path}")

    for index, case in enumerate(cases, start=1):
        result, used_fallback = _run_case(case, api_keys)
        payload["results"].append(result)
        _write_results(output_path, payload)
        actual = result["actual"]
        status = (
            "ERROR"
            if actual["error"]
            else "OK (fallback key)"
            if used_fallback
            else "OK"
        )
        print(f"[{index}/{len(cases)}] {case['id']}: {status}")

    print(f"Finished. Results: {output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
