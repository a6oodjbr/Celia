# Celia

Celia is a menu discovery and ordering assistant.

The repository is organized into two application areas:

- `backend/` — Python API, chatbot, scraping pipeline, tests, and backend data.
- `frontend/` — frontend application workspace.
- `database/` — Supabase schema and teardown scripts.

To run the backend, install `backend/requirements.txt`, configure the root `.env`,
then run commands from `backend/`, such as `python main.py` or
`uvicorn src.api.main:app --reload`.

## Live ordering setup

For existing Supabase installations with the sent/confirmed workflow, apply [database/live_orders.sql](database/live_orders.sql) before deploying the API. Fresh installs include these changes in [database/menu.sql](database/menu.sql). Set a private numeric `ADMIN_PIN` in the backend environment and restart the API. The admin screen stays locked when the PIN is unset. Use one API worker because WebSocket subscriptions, PIN sessions and chat sessions live in memory. Admin sessions expire after eight hours.

Existing installations must also apply [database/table_qr.sql](database/table_qr.sql). In **QR & tables**, choose **Add table** and print the new code for each table. Replace old numbered QR codes. Customers open the table by scanning the restaurant QR. Anyone with a copy of that link can open the same table. Set `VITE_CUSTOMER_URL` to the customer site address reachable from guests’ phones. Staff can open the cart from any admin screen. To send a staff-created order to a connected customer, choose their table and enter either their registered phone number or the eight-character code displayed in their account. They must have the app open at that table. A Ready update plays a chime and displays an in-app message. Leaving both fields blank creates a table-only order. Accept a sent order to share its preparation estimate. Order updates use a notification chime and an on-screen message.

Run the isolated workflow tests from the backend directory with `python -m unittest test.test_live_orders`.
