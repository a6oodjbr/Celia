"""Run the Celia evaluation cases and save only observed agent actuals."""

from __future__ import annotations

import argparse
import json
import os
import re
import time
from pathlib import Path

import groq

from src.services.chat import Chatbot
from src.services.evaluation.agent_evaluation import collect_case_actuals, load_dataset


ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_INPUT = ROOT_DIR / "data/agent_evaluation/celia_agent_evaluation_dataset.jsonl"
DEFAULT_OUTPUT = ROOT_DIR / "data/agent_evaluation/celia_agent_actuals.jsonl"


def evaluation_api_keys() -> list[str]:
    """Read EV_API_KEY, EV_API_KEY1, EV_API_KEY2, ... without logging them."""
    names = [name for name in os.environ if re.fullmatch(r"EV_API_KEY\d*", name)]
    names.sort(key=lambda name: int(name.removeprefix("EV_API_KEY") or "0"))
    return [os.environ[name].strip() for name in names if os.environ[name].strip()]


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Collect actual Celia agent outputs for the evaluation dataset."
    )
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument(
        "--delay-seconds",
        type=float,
        default=0,
        help="Seconds to wait between completed cases (useful for RPM limits).",
    )
    args = parser.parse_args()

    dataset = load_dataset(args.input)
    api_keys = evaluation_api_keys()
    if not api_keys:
        raise RuntimeError("No EV_API_KEY keys were found in the environment.")
    print(f"Loaded {len(api_keys)} evaluation API keys", flush=True)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    existing = load_dataset(args.output) if args.output.exists() else []
    completed = {
        str(row.get("id")): row
        for row in existing
        if row.get("actual_answer") is not None
    }
    total = len(dataset)

    for index, case in enumerate(dataset, start=1):
        case_id = str(case["id"])
        if case_id in completed:
            print(f"Skipping {case_id} ({index}/{total}) - already completed", flush=True)
            continue
        actuals = None
        for key_index, api_key in enumerate(api_keys, start=1):
            try:
                actuals = collect_case_actuals(
                    case,
                    chatbot_factory=lambda api_key=api_key: Chatbot(
                        api_key=api_key,
                        raise_api_errors=True,
                    ),
                )
                break
            except groq.APIError as exc:
                print(
                    f"{case_id}: evaluation key {key_index}/{len(api_keys)} failed; trying next key.",
                    flush=True,
                )
                if key_index == len(api_keys):
                    print(f"Stopped at {case_id}: all evaluation keys failed.", flush=True)
                    print(str(exc), flush=True)
                    print(
                        f"Completed cases are saved in {args.output}; rerun to resume.",
                        flush=True,
                    )
                    return
        assert actuals is not None
        completed[case_id] = {**case, **actuals}
        with args.output.open("w", encoding="utf-8") as file:
            for row in (completed.get(str(item["id"]), item) for item in dataset):
                file.write(json.dumps(row, ensure_ascii=False) + "\n")
        print(f"Completed {case_id} ({index}/{total})", flush=True)
        if args.delay_seconds > 0 and index < total:
            time.sleep(args.delay_seconds)

    print(f"Collected actuals for {len(completed)}/{total} cases")
    print(f"Saved to {args.output}")


if __name__ == "__main__":
    main()
