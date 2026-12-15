"""Sentence Transformers embedding generation."""

from __future__ import annotations

from collections.abc import Sequence
from functools import lru_cache

import torch
from sentence_transformers import SentenceTransformer

from src.config.settings import settings
from src.dtos.food import FoodDTO


def embedding_text(food: FoodDTO) -> str:
    """Build the searchable text represented by a menu item."""
    return "\n".join(
        (
            f"Name: {food.name}",
            f"Category: {food.category}",
            f"Description: {food.description}",
            f"Ingredients: {', '.join(food.ingredients)}",
            f"Tags: {', '.join(food.tags)}",
        )
    )


def _resolve_device() -> str:
    configured_device = settings.embedding_device.strip().lower()
    if configured_device == "auto":
        return "cuda" if torch.cuda.is_available() else "cpu"
    if configured_device == "cuda" and not torch.cuda.is_available():
        raise RuntimeError(
            "EMBEDDING_DEVICE=cuda was requested, but CUDA is unavailable. "
            "Install a CUDA-enabled PyTorch build and an NVIDIA driver."
        )
    return configured_device


@lru_cache(maxsize=1)
def _model() -> SentenceTransformer:
    return SentenceTransformer(
        settings.embedding_model,
        device=_resolve_device(),
        model_kwargs={"torch_dtype": torch.float32},
    )


def warm_up_model() -> None:
    """Load the embedding model during application startup.

    The model remains cached by ``_model``; this only moves its one-time load
    cost from the first customer query to process initialization.
    """
    _model()


def embed_documents(foods: Sequence[FoodDTO]) -> list[list[float]]:
    """Create normalized document embeddings for menu items."""
    if not foods:
        return []

    embeddings = _model().encode(
        [embedding_text(food) for food in foods],
        prompt_name="Document",
        batch_size=settings.embedding_batch_size,
        convert_to_numpy=True,
        normalize_embeddings=True,
        show_progress_bar=False,
    )
    result = [embedding.tolist() for embedding in embeddings]
    if len(result) != len(foods):
        raise RuntimeError(
            f"Expected {len(foods)} document embeddings, got {len(result)}."
        )
    _validate_dimensions(result)
    return result


def embed_query(query: str) -> list[float]:
    """Create a normalized retrieval-query embedding."""
    if not query.strip():
        raise ValueError("The search query must not be empty.")

    embedding = _model().encode(
        query,
        prompt_name="SearchQuery",
        convert_to_numpy=True,
        normalize_embeddings=True,
        show_progress_bar=False,
    )
    result = embedding.tolist()
    _validate_dimensions([result])
    return result


def _validate_dimensions(embeddings: Sequence[Sequence[float]]) -> None:
    if any(
        len(embedding) != settings.embedding_dimensions for embedding in embeddings
    ):
        raise RuntimeError(
            f"{settings.embedding_model} must return "
            f"{settings.embedding_dimensions}-dimensional embeddings."
        )
