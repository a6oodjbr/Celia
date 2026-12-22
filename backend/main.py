"""Start the Celia FastAPI backend from the backend directory."""

import uvicorn

from src.api.main import app


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
