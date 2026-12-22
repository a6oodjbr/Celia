from datetime import date

from pydantic import BaseModel, Field


class CustomerDetails(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=6, max_length=30)
    birth_date: date


class CustomerCredentials(BaseModel):
    phone: str = Field(min_length=6, max_length=30)
    birth_date: date


class SessionRequest(BaseModel):
    token: str = Field(min_length=1, max_length=128)


class CustomerResponse(BaseModel):
    token: str
    id: str
    name: str
    phone: str
