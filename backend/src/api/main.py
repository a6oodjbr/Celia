"""FastAPI application entrypoint."""


import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.api.routers.tables import router as tables_router
from src.api.routers.chat import router as chat_router
from src.api.routers.menu import router as menu_router
from src.api.routers.orders import router as orders_router, run_order_timers
from src.services.supabase.client import is_supabase_configured
from src.api.routers.favorites import router as favorites_router
from src.api.routers.customers import router as customers_router
from src.services.supabase.embeddings import warm_up_model


@asynccontextmanager
async def lifespan(application: FastAPI):
    """Load the embedding model before the API accepts its first request."""
    application.state.model_ready = False
    warm_up_model()
    application.state.model_ready = True
    timers = asyncio.create_task(run_order_timers()) if is_supabase_configured() else None
    try:
        yield
    finally:
        if timers:
            timers.cancel()
            with suppress(asyncio.CancelledError):
                await timers
        application.state.model_ready = False


app = FastAPI(title="Celia API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
        "http://localhost:5173",
        "http://localhost:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(tables_router, prefix="/api")
app.include_router(chat_router, prefix="/api")
app.include_router(menu_router, prefix="/api")
app.include_router(orders_router, prefix="/api")
app.include_router(favorites_router, prefix="/api")
app.include_router(customers_router, prefix="/api")


@app.get("/health", tags=["system"])
def health() -> dict[str, str | bool]:
    ready = getattr(app.state, "model_ready", False)
    return {"status": "ok" if ready else "starting", "model_ready": ready}
