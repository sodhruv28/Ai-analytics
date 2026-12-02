import json
import logging
from functools import lru_cache
from typing import Annotated

from cryptography.fernet import Fernet
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

logger = logging.getLogger(__name__)

DEV_SECRET_PLACEHOLDER = "dev-change-me-to-a-long-random-secret-key-at-least-32-chars"
DEV_ENCRYPTION_PLACEHOLDER = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="


def normalize_database_url(url: str) -> str:
    """Convert Render/standard postgres:// or postgresql:// URLs to psycopg3 dialect."""
    trimmed = url.strip()
    if trimmed.startswith("postgres://"):
        return "postgresql+psycopg://" + trimmed[len("postgres://") :]
    if trimmed.startswith("postgresql://"):
        return "postgresql+psycopg://" + trimmed[len("postgresql://") :]
    return trimmed


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Founders Key BI API"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"
    CORS_ORIGINS: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://localhost:3000",
            "https://tactiqs.netlify.app",
        ]
    )
    ENABLE_SCHEDULER: bool = False
    ALLOW_PUBLIC_REGISTRATION: bool = False

    # Database
    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/ai_analytics"

    # Security
    SECRET_KEY: str = DEV_SECRET_PLACEHOLDER
    ENCRYPTION_KEY: str = DEV_ENCRYPTION_PLACEHOLDER
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14
    JWT_ALGORITHM: str = "HS256"

    # AI (Google Gemini)
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.8-flash"
    GEMINI_FALLBACK_MODEL: str = "gemini-flash-lite-latest"
    GEMINI_API_VERSION: str = "v1beta"

    # External OAuth / Platform APIs
    FRONTEND_URL: str = "http://localhost:5173"
    META_APP_ID: str = ""
    META_APP_SECRET: str = ""
    META_REDIRECT_URI: str = "http://localhost:8000/api/v1/accounts/oauth/meta/callback"
    META_GRAPH_VERSION: str = "v21.0"
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = "http://localhost:8000/api/v1/accounts/oauth/google/callback"
    YOUTUBE_REDIRECT_URI: str = "http://localhost:8000/api/v1/accounts/oauth/youtube/callback"
    LINKEDIN_CLIENT_ID: str = ""
    LINKEDIN_CLIENT_SECRET: str = ""
    LINKEDIN_REDIRECT_URI: str = "http://localhost:8000/api/v1/accounts/oauth/linkedin/callback"
    LINKEDIN_API_VERSION: str = "202510"
    MAX_EXCEL_UPLOAD_MB: int = 10

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def _normalize_db_url(cls, value: object) -> object:
        if isinstance(value, str):
            return normalize_database_url(value)
        return value

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def _parse_cors_origins(cls, value: object) -> object:
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                return json.loads(raw)
            return [origin.strip() for origin in raw.split(",") if origin.strip()]
        return value

    @model_validator(mode="after")
    def validate_security_settings(self) -> "Settings":
        try:
            Fernet(self.ENCRYPTION_KEY.encode("utf-8"))
        except Exception as exc:
            raise ValueError("ENCRYPTION_KEY must be a valid 32-byte url-safe base64 Fernet key") from exc

        env = self.ENVIRONMENT.lower()
        is_non_dev = env not in ("development", "dev", "local", "test")

        if is_non_dev:
            if self.SECRET_KEY == DEV_SECRET_PLACEHOLDER or len(self.SECRET_KEY) < 32:
                raise ValueError("SECRET_KEY must be set to a strong >=32-char secret outside dev/test")
            if self.ENCRYPTION_KEY == DEV_ENCRYPTION_PLACEHOLDER:
                raise ValueError("ENCRYPTION_KEY must be rotated from the example key outside dev/test")
        elif env != "test" and (
            self.SECRET_KEY == DEV_SECRET_PLACEHOLDER or self.ENCRYPTION_KEY == DEV_ENCRYPTION_PLACEHOLDER
        ):
            logger.warning("Using development placeholder SECRET_KEY/ENCRYPTION_KEY; rotate before deployment.")

        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
