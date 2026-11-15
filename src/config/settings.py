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
    rerank_name_exact_weight: float = float(
        os.getenv("RERANK_NAME_EXACT_WEIGHT", "0.22")
    )
    rerank_name_coverage_weight: float = float(
        os.getenv("RERANK_NAME_COVERAGE_WEIGHT", "0.035")
    )
    rerank_metadata_coverage_weight: float = float(
        os.getenv("RERANK_METADATA_COVERAGE_WEIGHT", "0.045")
    )
    rerank_ingredient_weight: float = float(
        os.getenv("RERANK_INGREDIENT_WEIGHT", "0.025")
    )
    rerank_tag_weight: float = float(
        os.getenv("RERANK_TAG_WEIGHT", "0.02")
    )
    rerank_category_weight: float = float(
        os.getenv("RERANK_CATEGORY_WEIGHT", "0.015")
    )
    rerank_description_weight: float = float(
        os.getenv("RERANK_DESCRIPTION_WEIGHT", "0.01")
    )
    rerank_negation_penalty: float = float(
        os.getenv("RERANK_NEGATION_PENALTY", "0.12")
    )
    rerank_constraint_match_weight: float = float(
        os.getenv("RERANK_CONSTRAINT_MATCH_WEIGHT", "0.08")
    )
    rerank_constraint_mismatch_penalty: float = float(
        os.getenv("RERANK_CONSTRAINT_MISMATCH_PENALTY", "0.08")
    )
    rerank_popular_weight: float = float(
        os.getenv("RERANK_POPULAR_WEIGHT", "0.12")
    )

    @property
    def supabase_connection_configured(self) -> bool:
        return all((self.supabase_url, self.supabase_service_role_key))

    @property
    def supabase_configured(self) -> bool:
        return self.supabase_connection_configured


settings = Settings()
