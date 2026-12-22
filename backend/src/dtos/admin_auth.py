from pydantic import BaseModel


class Login(BaseModel):
    pin: str
