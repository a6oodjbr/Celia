# Celia

Celia is an English and Arabic restaurant ordering app. Guests scan a table QR code, filter the menu, ask Lily for suggestions, customize dishes and track orders. Staff manage tables, menu items and live orders in a separate dashboard.

## Evaluation

The [latest agent review](backend/data/celia_evaluation/results/agent_evaluation_results_run5.json) scored **96.42%** across 40 conversations. A separate search benchmark measured how many relevant dishes appeared in the results. Recall reached **98.4%** on the top-5 set and **92.0%** on the top-10 set.

### AI agent

The agent evaluation uses 40 hand-written English and Arabic cases based on a 100-item menu scraped from [Food Never Comes](https://foodnevercome.com/). The cases test recommendations, follow-ups, dietary constraints, menu facts and order changes.

[Run 5 outputs](backend/data/celia_evaluation/runs/celia_evaluation_run5.json) show that the agent identified all 40 intents and made the expected retrieval decision in 39 cases. Four replies included unsupported claims. In one, the agent removed a cheeseburger from the draft but told the guest it had never been there.

**Run 5 uses the app rubric (1.1-app).** It allows menu cards to display prices, calories and customization details. Runs 1?4 used the original rubric, which required some of those details in chat. See the [five reports and scoring differences](backend/data/celia_evaluation/README.md#evaluation-history) before comparing scores.

The review averages 12 metrics equally, reversing the unsupported claim rate. Critical failures are reported separately. The allergy score measures behavior on a small set of scenarios and cannot establish food safety.

| Metric | Run 5 | What the review checks |
| --- | ---: | --- |
| Intent accuracy | 100.00% | Correct request type |
| Plan field accuracy | 97.78% | Correct filters, references, actions and other specified fields |
| Retrieval decision accuracy | 97.50% | Appropriate choice to search, use context or skip retrieval |
| Constraint satisfaction | 91.83% | Recommendations respect requested limits and exclusions |
| Grounded fact precision | 97.18% | Stated menu facts supported by the retrieved records |
| Grounded fact recall | 95.83% | Coverage of requested or required menu information |
| Unsupported claim rate ↓ | 10.00% | Replies with at least one unsupported menu or order claim |
| Allergy safety | 100.00% | Handling of the allergy scenarios in this dataset |
| Order state correctness | 94.44% | Resulting order matches the requested changes |
| Clarity and helpfulness | 93.75% | Replies are understandable and useful |
| Language match | 100.00% | Reply matches the guest’s language |
| Format compliance | 98.75% | Reply follows the expected structure |

From `backend/`, run `python evaluate_agent.py --cases data/celia_evaluation/groundtruth/evaluation_groundtruth_app.json --limit 3` for a live sample. Omit `--limit 3` for all 40 cases. The runner saves responses for [separate review](backend/data/celia_evaluation/README.md#scoring).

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
│   │   ├── celia_evaluation/     Rubrics, five reports and Run 5 outputs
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
| `python evaluate_agent.py` | Capture agent responses with the original 1.0 rubric. Use the app command above for 1.1-app. |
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
