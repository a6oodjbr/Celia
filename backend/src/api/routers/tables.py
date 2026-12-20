"""Admin-issued table links. The QR credential is independent of the table number."""
from contextlib import contextmanager
from uuid import UUID

from postgrest.exceptions import APIError

from fastapi import APIRouter, Depends, Header, HTTPException, Response

from src.api.admin_auth import require_admin
from src.services.supabase.client import create_supabase_client

router = APIRouter(prefix="/tables", tags=["tables"])


def registry():
    return create_supabase_client().table("dining_tables")


@contextmanager
def table_access(*, admin: bool = False):
    try:
        yield
    except APIError as exc:
        if exc.code != "PGRST205":
            raise
        message = (
            "QR tables unavailable. Check database/table_qr.sql in Supabase and retry."
            if admin else "Table service temporarily unavailable."
        )
        raise HTTPException(503, message) from exc


def resolve_table(token: str) -> int:
    try:
        credential = str(UUID(token))
    except ValueError:
        raise HTTPException(403, "Scan a valid table QR code.") from None
    with table_access():
        rows = registry().select("table_number").eq("token", credential).limit(1).execute().data
    if not rows:
        raise HTTPException(403, "Scan a valid table QR code.")
    return rows[0]["table_number"]


def require_table(x_table_token: str = Header(default="")) -> int:
    return resolve_table(x_table_token)


def check_session(table: int, session: str) -> None:
    if session != f"table-{table}":
        raise HTTPException(403, "The session does not match the table QR code.")


@router.post("/open")
def open_table(table: int = Depends(require_table)):
    return {"table_number": table}


@router.get("", dependencies=[Depends(require_admin)])
def list_tables(response: Response):
    response.headers["Cache-Control"] = "no-store"
    with table_access(admin=True):
        return registry().select("table_number,token").order("table_number").execute().data


@router.post("", dependencies=[Depends(require_admin)], status_code=201)
def add_table():
    with table_access(admin=True):
        return registry().insert({}).execute().data[0]
