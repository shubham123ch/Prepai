from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi import status
from google import genai
from google.genai import types

from app.core.config import Settings, get_settings
from app.core.errors import AppError


@dataclass(frozen=True)
class EphemeralVoiceToken:
    token: str
    model: str
    api_version: str
    expires_at: str


class VoiceTokenProvider(ABC):
    """Abstraction for minting short-lived client credentials for Gemini Live API."""

    @abstractmethod
    async def mint_ephemeral_token(
        self,
        *,
        session_id: str,
        language: str,
        system_instruction: str,
    ) -> EphemeralVoiceToken:
        raise NotImplementedError


class GeminiLiveTokenProvider(VoiceTokenProvider):
    """Mints single-session short-lived ephemeral tokens using v1beta auth_tokens.

    Never returns or logs the permanent GEMINI_API_KEY / PREPAI_GEMINI_API_KEY.
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def mint_ephemeral_token(
        self,
        *,
        session_id: str,
        language: str,
        system_instruction: str,
    ) -> EphemeralVoiceToken:
        api_key = self._settings.effective_gemini_api_key
        if not api_key:
            raise AppError(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                code="AI_NOT_CONFIGURED",
                message=(
                    "A valid Gemini API key is required on the backend to mint ephemeral "
                    "Gemini Live voice session tokens."
                ),
            )

        now = datetime.now(UTC)
        expires = now + timedelta(seconds=self._settings.voice_token_ttl_seconds)
        new_session_expires = now + timedelta(minutes=self._settings.voice_session_max_minutes)

        client = genai.Client(
            api_key=api_key,
            http_options={"api_version": self._settings.gemini_api_version},
        )
        # Do NOT log the returned token value anywhere.
        token_resp = client.auth_tokens.create(
            config=types.CreateAuthTokenConfig(
                uses=1,
                expire_time=expires,
                new_session_expire_time=new_session_expires,
                live_connect_constraints=types.LiveConnectConstraints(
                    model=self._settings.gemini_live_model,
                    config=types.LiveConnectConfig(
                        response_modalities=[types.Modality.AUDIO],
                        system_instruction=types.Content(
                            parts=[types.Part.from_text(text=system_instruction)]
                        ),
                    ),
                ),
            )
        )
        token_name = getattr(token_resp, "name", "") or ""
        if not token_name:
            raise AppError(
                status_code=status.HTTP_502_BAD_GATEWAY,
                code="VOICE_TOKEN_FAILED",
                message="Gemini Live provisioning did not return a valid ephemeral token.",
            )

        return EphemeralVoiceToken(
            token=token_name,
            model=self._settings.gemini_live_model,
            api_version=self._settings.gemini_api_version,
            expires_at=expires.isoformat(),
        )


def get_voice_token_provider() -> VoiceTokenProvider:
    return GeminiLiveTokenProvider(get_settings())
