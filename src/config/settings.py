"""Runtime configuration loaded from environment variables."""

import os
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    supabase_url: str = os.getenv("SUPABASE_URL", "")
    supabase_service_role_key: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    embedding_model: str = os.getenv("EMBEDDING_MODEL", "google/embeddinggemma-2")
    embedding_device: str = os.getenv("EMBEDDING_DEVICE", "auto")
    embedding_batch_size: int = int(os.getenv("EMBEDDING_BATCH_SIZE", "32"))

    @property
    def supabase_connection_configured(self) -> bool:
        return all((self.supabase_url, self.supabase_service_role_key))

    @property
    def supabase_configured(self) -> bool:
        return self.supabase_connection_configured


settings = Settings()
