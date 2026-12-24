from functools import lru_cache

from fastapi import status
from google import genai
from google.genai import types

from app.ai.providers.base import AIProvider, GenerationResult
from app.core.config import Settings, get_settings
from app.core.errors import AppError


class GeminiProvider(AIProvider):
    """Official google-genai SDK implementation of AIProvider.

    Keeps GEMINI_API_KEY strictly on the backend and uses configurable model IDs
    (defaults verified against Google AI Studio docs in Dec 2026:
    gemini-3.8-flash for text generation, gemini-embedding-001 for embeddings).
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client: genai.Client | None = None

    def _get_client(self) -> genai.Client:
        if not self._settings.ai_configured:
            raise AppError(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                code="AI_NOT_CONFIGURED",
                message=(
                    "GEMINI_API_KEY is not configured on the backend. "
                    "Set it in the server environment to enable live AI generation and embeddings."
                ),
            )
        if self._client is None:
            self._client = genai.Client(api_key=self._settings.effective_gemini_api_key)
        return self._client

    async def generate_text(
        self,
        prompt: str,
        *,
        system_instruction: str | None = None,
        temperature: float = 0.2,
    ) -> GenerationResult:
        client = self._get_client()
        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            temperature=temperature,
        )
        response = client.models.generate_content(
            model=self._settings.gemini_text_model,
            contents=prompt,
            config=config,
        )
        usage = getattr(response, "usage_metadata", None)
        input_tokens = int(getattr(usage, "prompt_token_count", 0) or 0)
        output_tokens = int(getattr(usage, "candidates_token_count", 0) or 0)
        return GenerationResult(
            text=(response.text or "").strip(),
            model=self._settings.gemini_text_model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        client = self._get_client()
        result = client.models.embed_content(
            model=self._settings.embedding_model,
            contents=texts,
            config=types.EmbedContentConfig(
                output_dimensionality=self._settings.embedding_dimensions
            ),
        )
        embeddings = getattr(result, "embeddings", None) or []
        return [list(emb.values) for emb in embeddings]


@lru_cache(maxsize=1)
def get_ai_provider() -> AIProvider:
    return GeminiProvider(get_settings())
