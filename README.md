# Celia

Celia is a menu discovery and ordering assistant.

The repository is organized into two application areas:

- `backend/` — Python API, chatbot, scraping pipeline, tests, and backend data.
- `frontend/` — frontend application workspace.
- `database/` — Supabase schema and teardown scripts.

To run the backend, install `backend/requirements.txt`, configure the root `.env`,
then run commands from `backend/`, such as `python main.py` or
`uvicorn src.api.main:app --reload`.
