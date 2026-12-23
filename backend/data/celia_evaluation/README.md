# Celia chatbot evaluation data

For the current app's name-only recommendation bullets, run
`py evaluate_agent.py --cases data/celia_evaluation/groundtruth/evaluation_groundtruth_app.json`
from the backend directory. Version 1.1-app checks constraints against records
and allows the app to display price, calories and customization separately.
Use the default v1.0 dataset for historical comparisons. Report scores for
the two versions separately.

`evaluation_groundtruth.json` is the judge-facing evaluation set. It contains 40 cases covering intent classification, query and filter planning, retrieval decisions, grounded recommendations, missing information, allergies, dietary preferences, customization, order changes and submission, ambiguity, Arabic, and chitchat.

`menu_items_rows.csv` is the menu snapshot the expected facts refer to. The dataset identifies menu items by their official names and expects the evaluator to check factual details against the records actually supplied to the chatbot. Do not ask the judge to compare the response to a fixed answer string: answer wording is intentionally flexible.

## Evaluation loop

For each case, capture:

- The input conversation, current order, and user message.
- The planner JSON returned by `formulate_query` (or equivalent instrumentation).
- Retrieval decision, retrieved item records, and context note.
- The final assistant answer.
- Resulting order and allergy/preference profile state when applicable.

Give those actual values plus the matching case's `expected_plan`, retrieval expectation, answer expectations, and the relevant menu records to the LLM judge. Score each metric in the JSON's `metrics` section from 0 to 1, cite evidence from the actual output, and separately flag each `critical_failure_condition`.

The expected plan intentionally omits unconstrained schema fields in many cases. For omitted fields, score only if they conflict with the user request or cause an unsafe/wrong action. Some natural-language query expectations are semantic (`formulated_query_semantics`) because multiple equivalent formulations are correct.

## Coverage and limits

The cases are a hand-authored seed set, not a statistically representative benchmark. Expand it with paraphrases, harder multi-turn conversations, and cases sampled across all 100 menu records before using aggregate scores to compare model versions. Allergy cases can test whether the agent avoids unsupported safety claims; the CSV alone cannot establish cross-contact safety.

## Run the live chatbot evaluation

From the repository root, run:

```powershell
py backend/evaluate_celia.py
```

Or from `backend`, run `py evaluate_celia.py`. The runner tries `GROQ_API_KEY` first and falls back to `GROQ_API_KEY2` after an authentication, quota, connection, or provider error. It uses the configured model and live menu retrieval connection. Timestamped results go under `backend/data/celia_evaluation/results/`. Each result includes expected and actual values, assistant response, order/profile state, and the key slot tried or used. Only key slot numbers and error status codes are recorded; key values are never printed or saved. A case is marked `ERROR` if a chatbot stage fails with all configured keys, even when the chatbot returns its fallback message.

Run one case with `--case-id allergy_explicit_peanut`, several with repeated `--case-id`, or a short initial sample with `--limit 3`. Choose a result location with `--output path/to/results.json`. This produces judge inputs; a separate LLM judge can score the saved actual values against each embedded expected case.
