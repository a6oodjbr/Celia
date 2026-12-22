# Celia

Celia is an English and Arabic restaurant ordering app. Guests scan a table QR code, filter the menu, ask Lily for suggestions, customize dishes and track orders. Staff manage tables, menu items and live orders in a separate dashboard.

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
