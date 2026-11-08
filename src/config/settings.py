"""Runtime configuration loaded from environment variables."""

import os
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    supabase_url: str = os.getenv("SUPABASE_URL", "")
    supabase_service_role_key: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    scraper_base_url: str = os.getenv("SCRAPER_BASE_URL", "")
    request_timeout: float = float(os.getenv("REQUEST_TIMEOUT", "30"))
    supabase_http_timeout: float = float(os.getenv("SUPABASE_HTTP_TIMEOUT", "120"))
    supabase_rest_timeout: float = float(os.getenv("SUPABASE_REST_TIMEOUT", "20"))
    embedding_model: str = os.getenv("EMBEDDING_MODEL", "google/embeddinggemma-2")
    embedding_device: str = os.getenv("EMBEDDING_DEVICE", "auto")
    embedding_batch_size: int = int(os.getenv("EMBEDDING_BATCH_SIZE", "32"))
    embedding_dimensions: int = int(os.getenv("EMBEDDING_DIMENSIONS", "768"))
    delete_batch_size: int = int(os.getenv("DELETE_BATCH_SIZE", "500"))
    search_default_limit: int = int(os.getenv("SEARCH_DEFAULT_LIMIT", "10"))
    search_default_threshold: float = float(
        os.getenv("SEARCH_DEFAULT_THRESHOLD", "0.6")
    )

    @property
    def supabase_connection_configured(self) -> bool:
        return all((self.supabase_url, self.supabase_service_role_key))

    @property
    def supabase_configured(self) -> bool:
        return self.supabase_connection_configured


settings = Settings()
