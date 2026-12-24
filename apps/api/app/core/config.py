from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "PrepAI"
    app_version: str = "0.2.0"
    app_env: Literal["development", "staging", "production", "test"] = "development"
    app_debug: bool = True

    app_base_url: str = "http://localhost:3000"
    api_base_url: str = "http://localhost:8000"

    firebase_project_id: str = ""
    firebase_storage_bucket: str = ""
    firestore_database_id: str = "(default)"
    google_application_credentials: str = ""
    firebase_auth_emulator_host: str = ""
    firestore_emulator_host: str = ""
    firebase_storage_emulator_host: str = ""

    gemini_api_key: str = ""
    prepai_gemini_api_key: str = ""
    prepai_raw_gemini_api_key: str = ""
    gemini_text_model: str = "gemini-3.8-flash"
    gemini_live_model: str = "gemini-live-1"
    gemini_api_version: str = "v1beta"

    vector_provider: Literal["firestore", "vertex_ai"] = "firestore"
    embedding_model: str = "gemini-embedding-001"
    embedding_dimensions: int = Field(default=768, ge=128, le=3072)
    rag_chunk_size: int = Field(default=800, ge=200, le=4000)
    rag_chunk_overlap: int = Field(default=120, ge=0, le=800)
    rag_top_k: int = Field(default=5, ge=1, le=20)

    voice_session_max_minutes: int = Field(default=15, ge=1, le=60)
    voice_token_ttl_seconds: int = Field(default=60, ge=30, le=300)
    voice_max_concurrent_sessions: int = Field(default=2, ge=1, le=10)
    voice_enable_transcript: bool = True
    voice_enable_audio_storage: bool = False
    default_conversation_save_mode: Literal["none", "transcript", "audio_transcript"] = "none"
    voice_consent_policy_version: str = "2026-12-v1"
    voice_recording_retention_days: int = Field(default=30, ge=1, le=365)
    transcript_retention_days: int = Field(default=365, ge=1, le=1825)

    upload_max_file_size_mb: int = Field(default=50, ge=1, le=200)
    rate_limit_voice_sessions: int = Field(default=10, ge=1, le=100)
    rate_limit_window_seconds: int = Field(default=3600, ge=60, le=86400)

    cors_origins: str = "http://localhost:3000"

    @field_validator("default_conversation_save_mode")
    @classmethod
    def ensure_safe_default_mode(cls, value: str) -> str:
        # Never allow audio storage as default without explicit session consent.
        if value == "audio_transcript":
            raise ValueError("DEFAULT_CONVERSATION_SAVE_MODE cannot default to audio_transcript.")
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def using_emulators(self) -> bool:
        return bool(self.firebase_auth_emulator_host or self.firestore_emulator_host)

    @property
    def effective_firebase_project_id(self) -> str:
        if self.firebase_project_id and not self.firebase_project_id.startswith("YOUR_"):
            return self.firebase_project_id
        if self.using_emulators:
            return "demo-prepai"
        return ""

    @property
    def auth_configured(self) -> bool:
        return bool(self.effective_firebase_project_id)

    @property
    def effective_gemini_api_key(self) -> str:
        for candidate in (
            self.prepai_raw_gemini_api_key,
            self.prepai_gemini_api_key,
            self.gemini_api_key,
        ):
            cleaned = candidate.strip()
            if cleaned and not cleaned.startswith("YOUR_"):
                return cleaned
        return ""

    @property
    def ai_configured(self) -> bool:
        return bool(self.effective_gemini_api_key)

    @property
    def live_model_configured(self) -> bool:
        return bool(
            self.ai_configured
            and self.gemini_live_model
            and not self.gemini_live_model.startswith("YOUR_")
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
