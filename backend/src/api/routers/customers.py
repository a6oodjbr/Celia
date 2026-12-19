"""Simple customer identity endpoints for the customer ordering experience."""

import hashlib
import re
from datetime import date

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from src.services.supabase.client import create_supabase_client

router = APIRouter(prefix="/customers", tags=["customers"])


class CustomerDetails(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=6, max_length=30)
    birth_date: date


class CustomerCredentials(BaseModel):
    phone: str = Field(min_length=6, max_length=30)
    birth_date: date


class CustomerResponse(BaseModel):
    id: str
    name: str
    phone: str


def _phone(value: str) -> str:
    normalized = re.sub(r"[^0-9+]", "", value.strip())
    if len(re.sub(r"\D", "", normalized)) < 6:
        raise HTTPException(status_code=400, detail="Enter a valid phone number.")
    return normalized


def _birth_date_hash(value: date) -> str:
    return hashlib.sha256(value.isoformat().encode("utf-8")).hexdigest()


def _response(row: dict[str, object]) -> CustomerResponse:
    return CustomerResponse(id=str(row["id"]), name=str(row["name"]), phone=str(row["phone"]))


@router.post("/signup", response_model=CustomerResponse, status_code=201)
def signup(payload: CustomerDetails) -> CustomerResponse:
    phone = _phone(payload.phone)
    client = create_supabase_client()
    existing_response = (
        client.table("customer_profiles")
        .select("id")
        .eq("phone", phone)
        .limit(1)
        .execute()
    )
    if existing_response and existing_response.data:
        raise HTTPException(status_code=409, detail="That phone number is already registered.")
    try:
        row = client.table("customer_profiles").insert({
            "name": payload.name.strip(),
            "phone": phone,
            "birth_date_hash": _birth_date_hash(payload.birth_date),
        }).select("id,name,phone").execute()
    except Exception as exc:
        if "duplicate" in str(exc).lower() or "unique" in str(exc).lower():
            raise HTTPException(status_code=409, detail="That phone number is already registered.") from exc
        raise
    if not row or not row.data:
        raise HTTPException(status_code=503, detail="Unable to create the account.")
    return _response(row.data[0])


@router.post("/signin", response_model=CustomerResponse)
def signin(payload: CustomerCredentials) -> CustomerResponse:
    phone = _phone(payload.phone)
    response = (
        create_supabase_client()
        .table("customer_profiles")
        .select("id,name,phone,birth_date_hash")
        .eq("phone", phone)
        .limit(1)
        .execute()
    )
    row = response.data[0] if response and response.data else None
    if not row or row.get("birth_date_hash") != _birth_date_hash(payload.birth_date):
        raise HTTPException(status_code=401, detail="Phone number or birth date is incorrect.")
    return _response(row)
