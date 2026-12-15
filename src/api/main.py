"""FastAPI application entrypoint."""

from fastapi import FastAPI

from src.api.routers.chat import router as chat_router
from src.api.routers.orders import router as orders_router

app = FastAPI(title="Dine Agent API", version="1.0.0")
app.include_router(chat_router, prefix="/api")
app.include_router(orders_router, prefix="/api")


@app.get("/health", tags=["system"])
def health() -> dict[str, str]:
    return {"status": "ok"}
