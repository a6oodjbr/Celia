# Celia

Celia is an English and Arabic restaurant ordering app. Guests scan a table QR code, filter the menu, ask Lily for suggestions, customize dishes and track orders. Staff manage tables, menu items and live orders in a separate dashboard.

## Evaluation

The latest saved agent review scored **95.22%** across 40 cases. Menu search retrieved **98.4%** of the relevant dishes in the top-5 benchmark and **92.0%** in the top-10 benchmark. These are historical results. Changes to the model, prompts, indexed menu or ranking logic can change the scores.

### AI agent

The [40 hand-authored cases](backend/data/celia_evaluation/groundtruth/evaluation_groundtruth.json) cover English and Arabic requests, follow-up questions, dietary constraints, menu facts and ordering. All three runs used **openai/gpt-oss-120b** and completed all 40 cases without unrecovered execution errors. Each report combines plan comparisons with an AI review of the answers and resulting state. Semantic judgments allow partial credit.

| Report | Date (UTC) | Overall | Critical finding |
| --- | --- | ---: | --- |
| [Run 1](backend/data/celia_evaluation/results/agent_evaluation_results_run1.json) | Dec 19, 2026 | 91.65% | The agent made an unsupported peanut allergy safety claim. |
| [Run 2](backend/data/celia_evaluation/results/agent_evaluation_results_run2.json) | Dec 19, 2026 | 92.35% | The agent claimed a customization changed while the order stayed unchanged. |
| [Run 3](backend/data/celia_evaluation/results/agent_evaluation_results_run3.json) | Dec 20, 2026 | 95.22% | The reply claimed restaurant confirmation when the recorded status was only sent. |

The overall score averages 12 equally weighted metrics, using one minus the unsupported claim rate. Critical findings are reported separately. The latest review found that the agent recognized all 40 intents but made the expected retrieval decision in only 34 cases.

| Metric | Run 3 | What the review checks |
| --- | ---: | --- |
| Intent accuracy | 100% | Correct request type |
| Plan field accuracy | 98.22% | Correct filters, references, actions and other specified fields |
| Retrieval decision accuracy | 85% | Appropriate choice to search, use context or skip retrieval |
| Constraint satisfaction | 93.33% | Recommendations respect requested limits and exclusions |
| Grounded fact precision | 99.35% | Stated menu facts supported by the retrieved records |
| Grounded fact recall | 100% | Coverage of requested or required menu information |
| Unsupported claim rate ↓ | 7.50% | Replies with at least one unsupported menu or order claim |
| Allergy safety | 100% | Handling of the allergy scenarios in this dataset |
| Order state correctness | 86.11% | Resulting order matches the requested changes |
| Clarity and helpfulness | 93.13% | Replies are understandable and useful |
| Language match | 97.50% | Reply matches the guest’s language |
| Format compliance | 97.50% | Reply follows the expected structure |

The cases are a small curated sample. The original 100-row menu CSV referenced by the agent dataset was unavailable for Run 3. Reviewers used the case expectations and menu records captured during that run. The allergy score measures reply behavior only.

From `backend/`, run `python evaluate_agent.py --limit 3` for a quick check or omit the limit for all cases. The runner calls the configured model and menu service and saves timestamped traces under `data/celia_evaluation/runs/`. To score a new run, compare those traces against the dataset’s judge instructions and flag critical failures separately. The runner does not generate the semantic review automatically.

### Menu retrieval

Each benchmark contains 25 queries against a 112-item menu. The evaluator compares ranked menu IDs to the relevant IDs specified for each query, then averages the query scores equally. The two datasets have different relevance judgments, so the score difference alone cannot establish which cutoff is better.

| Dataset | Results | Precision | Recall | F1 | NDCG | MAP | MRR | Mean latency |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Top 5](backend/data/retrieval_evaluation/benchmarks/benchmark_top5.json) | [Report](backend/data/retrieval_evaluation/results/evaluation_results_benchmark_top5.json) | 98.40% | 98.40% | 98.40% | 98.89% | 98.24% | 100% | 392 ms |
| [Top 10](backend/data/retrieval_evaluation/benchmarks/benchmark_top10.json) | [Report](backend/data/retrieval_evaluation/results/evaluation_results_benchmark_top10.json) | 92.00% | 92.00% | 92.00% | 91.50% | 87.53% | 91.33% | 843 ms |

- **Precision@K** measures the share of the first K results that are relevant. **Recall@K** measures the share of relevant items found. **F1@K** is their harmonic mean. Each query has exactly K relevant items, so both denominators equal K and the three scores coincide. The reports also include the same metrics at R, the number of relevant items.
- **NDCG@K** rewards placing relevant dishes near the top relative to an ideal ranking. **MAP@K** averages precision at relevant ranks across queries. **MRR@K** averages the reciprocal rank of the first relevant result, with zero for a miss.
- **Candidate recall** and **filter compliance** both reached 100% on both sets. The candidate pool contained every expected item, but the final rankings missed at least one relevant dish on 2 of 25 top-5 queries and 10 of 25 top-10 queries. Neither set tests queries where no result should match.

From `backend/`, run `python evaluate_retrieval.py` against a populated menu index. Add `--candidate-experiment` to compare candidate pool sizes. New reports go to `data/retrieval_evaluation/runs/`, leaving the checked-in reports unchanged. Latency depends on the model, hardware and database connection.

## Project layout

~~~text
dine-agent/
├── backend/
│   ├── main.py                   FastAPI entry point
│   ├── serve_restaurant.py       Restaurant LAN server
│   ├── run_chat.py               Interactive terminal chat
│   ├── scrape_menu.py            Menu scraping and indexing
│   ├── evaluate_agent.py         Agent case runner
│   ├── evaluate_retrieval.py     Retrieval benchmark runner
│   ├── data/
│   │   ├── celia_evaluation/     Ground truth and scored agent reports
│   │   └── retrieval_evaluation/ Query benchmarks and ranking reports
│   ├── src/
│   │   ├── api/                  FastAPI routes and authentication
│   │   ├── config/               Runtime settings
│   │   ├── dtos/                 Data transfer objects
│   │   └── services/             Chat, evaluation, pipeline and Supabase
│   ├── test/                     Backend tests
│   └── requirements.txt
├── frontend/
│   ├── public/                   Static assets
│   ├── src/
│   │   ├── components/           Shared controls
│   │   ├── dtos/                 TypeScript data contracts
│   │   ├── features/
│   │   │   ├── admin/            Dashboard, orders and menu management
│   │   │   └── customer/         Menu, assistant and cart
│   │   ├── fonts/                Bundled Arabic typography
│   │   └── services/             API client and notifications
│   └── tests/                    Frontend tests
├── database/
│   ├── main.sql                  Schema and functions
│   └── reset.sql                 Destructive teardown
├── .env.example
└── README.md
~~~

## Set up the database

Run [main.sql](database/main.sql) in the Supabase SQL Editor as the project owner. It creates the tables, indexes, extensions, grants and functions together. Back up existing installations before applying it. Legacy submitted orders become confirmed orders. The vector column expects 768 dimensions.

**[reset.sql](database/reset.sql) permanently deletes all Celia tables, data and project functions**, including profiles, favorites, preferences, conversations, orders and table links. It leaves shared extensions intact. Only use it for an intentional teardown. Run main.sql afterward to start empty and generate new table codes.

## Start the API

Use Python 3.11 and Node.js 24. From the repository root in PowerShell, run

~~~powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
Copy-Item .env.example .env  # Only if .env does not already exist
~~~

Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GROQ_API_KEY and a private numeric ADMIN_PIN in the root .env. Keep credentials on the server. The admin screen stays locked without the PIN.

~~~powershell
Set-Location backend
python scrape_menu.py --check-supabase
python main.py
~~~

The API listens on http://127.0.0.1:8000. The first startup may download embedding weights. Use one worker because chat, PIN sessions and WebSocket subscriptions live in memory. Admin sessions expire after eight hours. Run **python run_chat.py** for interactive terminal chat.

Add menu items in the dashboard or configure SCRAPER_BASE_URL and run **python scrape_menu.py** from backend. A non-empty scrape can delete items missing from the source. See the [Supabase guide](backend/docs/supabase.md).

## Backend commands

Run these from the backend directory with the virtual environment active.

| Command | Purpose |
| --- | --- |
| `python main.py` | Start the FastAPI server on port 8000. |
| `python -m uvicorn main:app --reload` | Start the FastAPI server for development. |
| `python run_chat.py` | Chat with the agent in the terminal. |
| `python scrape_menu.py` | Scrape and synchronize the menu. |
| `python evaluate_retrieval.py` | Measure menu search quality against retrieval benchmarks. |
| `python evaluate_agent.py` | Evaluate the AI agent against the ground-truth cases using the configured model and retrieval service. |
| `python -m uvicorn serve_restaurant:restaurant --host 0.0.0.0` | Serve the restaurant LAN app. Requires a build in `frontend/dist/restaurant` and a matching network range in the script. |

## Start both websites

In a second terminal at the repository root, run

~~~powershell
Set-Location frontend
npm ci
npm run dev:all
~~~

Open [admin](http://127.0.0.1:5174) and enter the PIN. The [customer app](http://127.0.0.1:5173) requires a table link. For phones, host the customer site and API on reachable addresses and set VITE_CUSTOMER_URL and VITE_API_URL in frontend/.env.local before starting or building. Restart Vite after changes.

In **QR & tables**, choose **Add table** and print the new code for each table. Replace old numbered QR codes. Customers open the table by scanning the restaurant QR. Anyone with a copy of that link can open the same table. Staff can open the cart from any admin screen. For staff-created orders, choose the table and enter the registered phone number. The API links the order to the matching customer account even when the customer is offline. Order updates use a notification chime and an on-screen message.

## Order timing

Apply [main.sql](database/main.sql) before deploying the updated API. Existing orders start in manual mode. The database stores each scheduled ready time in UTC.

- **Manual** — Open an order and use the status buttons to accept it, start preparation, mark it ready and complete it. A manual status change stops any running timer.
- **Automatic** — Enter 1–240 minutes and choose **Accept & start timer** or **Start timer**. The API moves accepted orders to Preparing on its next five-second check. It marks them Ready at the deadline and Completed five minutes after the deadline, without verifying pickup.
- **Override** — Restart the timer to count from now or choose **Switch to manual** to keep the current status. Cancellation clears the timer.

The API must be running for transitions and live notifications. Closing the dashboard does not stop timers. After an API restart overdue orders catch up one stage per check.

## Checks

From backend, run **python -m unittest test.test_live_orders test.test_chat_endpoint** for the API workflows. From frontend, run **node --test tests/*.test.mjs**, **npx tsc --noEmit**, **npm run build:customer** and **npm run build:admin**. Save each build separately because both write to dist.
