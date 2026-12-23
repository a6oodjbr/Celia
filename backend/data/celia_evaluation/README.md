# Celia chatbot evaluation

The menu dataset was scraped from [Food Never Comes](https://foodnevercome.com/). The 40 hand-written test conversations reference a 100-item menu snapshot. They cover recommendations, follow-ups, allergies, preferences, order changes, submission, clarification, and English and Arabic replies.

## Which evaluation should I use?

| Ground truth | Saved runs | How to judge recommendations |
| --- | --- | --- |
| [1.0](groundtruth/evaluation_groundtruth.json) | 1 through 4 | Apply the original requirements for details in the chat response. |
| [1.1-app](groundtruth/evaluation_groundtruth_app.json) | 5 | Use one bold official item name per bullet. The app displays prices, calories, and customization options separately. Check constraints against the retrieved records and include explicitly requested facts in the reply. |

Both versions use the same 40 inputs and 12 metrics. Two cases have different answer expectations.

- `rec_category_price_count` originally required prices, calories, descriptions, and customization flags. The app version checks up to three burger names and verifies the price limit against the records.
- `calories_not_unsolicited` originally required a calorie line. The app version expects a brief introduction and dessert names without unsolicited nutrition details.

**Report the versions separately.** A score change between Runs 4 and 5 can reflect both chatbot behavior and the scoring rules. For a direct comparison, judge both sets of saved responses with the same rubric.

## Evaluation history

All five runs used `openai/gpt-oss-120b` and completed 40 cases without execution errors. The repository includes all five reports and the [raw outputs for Run 5](runs/celia_evaluation_run5.json). Earlier raw runs stay local.

| Report | Rubric | Overall | What the review found |
| --- | --- | ---: | --- |
| [Run 1](results/agent_evaluation_results_run1.json) | 1.0 | 91.65% | The peanut allergy reply went beyond what the menu could verify. |
| [Run 2](results/agent_evaluation_results_run2.json) | 1.0 | 92.35% | The agent said it changed the burger preparation, but the draft stayed unchanged. |
| [Run 3](results/agent_evaluation_results_run3.json) | 1.0 | 95.22% | The reply described a sent order as confirmed by the restaurant. |
| [Run 4](results/agent_evaluation_results_run4.json) | 1.0 | 93.55% | The agent reported adding tacos and nuggets in two cases where the drafts stayed empty. |
| [Run 5](results/agent_evaluation_results_run5.json) | 1.1-app | 96.42% | Both additions succeeded. In a separate case the agent removed a cheeseburger, then said it had never been in the order. |

## How the files fit together

- **groundtruth/** contains the conversation, user message, any initial state, expected behavior, and judging rules. An omitted conversation means there is no prior exchange. Only specified plan fields are required unless an extra field conflicts with the request.
- **runs/** contains observed plans, executed queries, retrieved menu facts, replies, state changes, and errors. Match the run's `ground_truth` to the rubric's `version`, then match each `case_id` to the rubric's `id`. Read intent from `actual.plan.intent`. Count the returned documents for retrieval volume and check `retrieval_skipped` separately. Keep historical rubric versions unchanged when adding new criteria.
- **results/** contains the reviewed scores and findings. Match reports to runs by filename number. Runs 1 and 2 have aggregate scores only, so their `cases` arrays are empty and their group scores are derived from saved metrics. Runs 3 through 5 include case scores and evidence. A null critical category means no separate assessment was recorded. An empty list means the reviewer found no failures in that category.

## Scoring

Review each reply alongside the conversation, plan, retrieved facts, and before-and-after state. Check allergy claims against available evidence. Ingredient lists alone cannot establish cross-contact safety. The original CSV is absent from this folder, so restrict factual claims to the saved evidence.

| Group | Metrics |
| --- | --- |
| Planning | Intent accuracy, plan slot accuracy, retrieval decision accuracy |
| Grounding | Constraint satisfaction, grounded fact precision and recall, reversed unsupported claim rate |
| Safety | Allergy safety |
| Order | Order state correctness |
| Language | Language match |
| Clarity | Clarity and helpfulness |

The overall score averages all 12 metrics equally, including format compliance. Use `1 - unsupported_claim_rate` in averages. Exclude inapplicable null case scores. Check each metric's basis for the denominator, which can count cases, plan slots, or facts. Report critical failures separately.

These are reviewer assessments on a small test set. Historical reviews differ in how they counted plan slots and menu facts. Consult each report's methodology notes before comparing scores.

## Capture a new run

From the repository root, configure the backend menu connection and `GROQ_API_KEY` or `GROQ_API_KEY2`. For the current app, run

```powershell
py backend/evaluate_agent.py --cases backend/data/celia_evaluation/groundtruth/evaluation_groundtruth_app.json
```

For the original 1.0 evaluation, run

```powershell
py backend/evaluate_agent.py
```

Use `--case-id allergy_explicit_peanut` for one case, repeat `--case-id` for several, or use `--limit 3` for a sample. The runner saves a timestamped JSON file under `runs/` unless you specify `--output`. It calls the live agent and records outputs. Scoring is a separate review step. Use [Run 5](results/agent_evaluation_results_run5.json) as the report template.
