from functools import lru_cache
from typing import Literal

from pydantic import Field, HttpUrl, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

HOSTED_MODEL = "Mistral-Small-3.2-24B-Instruct-2506"
HOSTED_URL = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1"


class Settings(BaseSettings):
    app_env: str = "development"
    cors_origins: str = "http://localhost:3000"
    auth_mode: str = "supabase"
    supabase_url: str = ""
    supabase_anon_key: str = ""
    llm_base_url: HttpUrl = HOSTED_URL
    llm_api_key: str = ""
    llm_timeout_seconds: float = Field(default=20, gt=0, le=60)
    llm_max_output_tokens: int = Field(default=1400, ge=64, le=4096)
    routing_mode: Literal["direct", "specialist"] = "direct"
    router_model: str = HOSTED_MODEL
    text_model: str = HOSTED_MODEL
    code_model: str = HOSTED_MODEL
    vision_model: str = HOSTED_MODEL
    combiner_model: str = HOSTED_MODEL
    image_model: str = "FLUX.1-schnell"
    tts_model: str = "Kokoro"
    whisper_model: str = ""
    whisper_api_url: str = ""
    whisper_api_key: str = ""
    tts_api_url: str = ""
    tts_api_key: str = ""
    image_api_url: str = ""
    image_api_key: str = ""
    max_upload_mb: int = 15
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("llm_base_url")
    @classmethod
    def require_https(cls, value: HttpUrl) -> HttpUrl:
        if (value.scheme != "https" or value.username or value.password or value.query or value.fragment
                or value.host in {"localhost", "127.0.0.1", "[::1]"}):
            raise ValueError("LLM_BASE_URL must be a hosted HTTPS API base URL without credentials in the URL.")
        return value

    @property
    def completion_url(self) -> str:
        return str(self.llm_base_url).rstrip("/") + "/chat/completions"

    @property
    def model_headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.llm_api_key}"} if self.llm_api_key else {}

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

@lru_cache
def get_settings() -> Settings:
    return Settings()
