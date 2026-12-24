from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class GenerationResult:
    text: str
    model: str
    input_tokens: int
    output_tokens: int


class AIProvider(ABC):
    """Provider abstraction so Gemini models can be swapped without touching domain logic."""

    @abstractmethod
    async def generate_text(
        self,
        prompt: str,
        *,
        system_instruction: str | None = None,
        temperature: float = 0.2,
    ) -> GenerationResult:
        raise NotImplementedError

    @abstractmethod
    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        raise NotImplementedError


@dataclass(frozen=True)
class VectorChunk:
    chunk_id: str
    text: str
    metadata: dict[str, Any]
    score: float


class VectorStore(ABC):
    """Vector retrieval abstraction (Firestore Vector Search first, Vertex AI later)."""

    @abstractmethod
    async def upsert(
        self,
        chunk_id: str,
        embedding: list[float],
        text: str,
        metadata: dict[str, Any],
    ) -> None:
        raise NotImplementedError

    @abstractmethod
    async def query(
        self,
        embedding: list[float],
        *,
        top_k: int = 5,
        filters: dict[str, Any] | None = None,
    ) -> list[VectorChunk]:
        raise NotImplementedError
