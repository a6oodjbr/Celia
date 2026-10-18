"""Runtime configuration loaded from environment variables."""

import os
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    supabase_url: str = os.getenv("SUPABASE_URL", "")
    supabase_service_role_key: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    gemini_embedding_model: str = os.getenv(
        "GEMINI_EMBEDDING_MODEL", "gemini-embedding-001"
    )

    @property
    def supabase_connection_configured(self) -> bool:
        return all((self.supabase_url, self.supabase_service_role_key))

    @property
    def supabase_configured(self) -> bool:
        return all(
            (
                self.supabase_connection_configured,
                self.gemini_api_key,
            )
        )


settings = Settings()
