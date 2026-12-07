import os
from functools import lru_cache
from typing import Literal

from pydantic import Field, HttpUrl, SecretStr, field_validator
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
    routing_mode: Literal["qwen", "direct", "specialist"] = "qwen"
    qwen_base_url: HttpUrl | None = None
    qwen_api_key: SecretStr = SecretStr("")
    qwen_allow_anonymous_smoke: bool = False
    qwen_router_timeout: float = Field(default=9, ge=3, le=15)
    qwen_pass_timeout: float = Field(default=17, ge=5, le=25)
    qwen_total_timeout: float = Field(default=39, ge=15, le=56)
    qwen_router_model: str = "Qwen/Qwen2.5-3B-Instruct"
    qwen_general_model: str = "Qwen/Qwen2.5-7B-Instruct"
    qwen_code_model: str = "Qwen/Qwen2.5-Coder-7B-Instruct"
    qwen_service_token: SecretStr = SecretStr("")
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

    @field_validator("llm_base_url", "qwen_base_url", mode="before")
    @classmethod
    def require_https(cls, raw) -> HttpUrl | None:
        if raw is None or raw == "":
            return None
        value = HttpUrl(raw) if isinstance(raw, str) else raw
        if (value.scheme != "https" or value.username or value.password or value.query or value.fragment
                or value.host in {"localhost", "127.0.0.1", "[::1]"}):
            raise ValueError("LLM_BASE_URL must be a hosted HTTPS API base URL without credentials in the URL.")
        return value

    @property
    def qwen_configured(self) -> bool:
        ids = {self.qwen_router_model.casefold(), self.qwen_general_model.casefold(), self.qwen_code_model.casefold()}
        smoke_only = (
            self.qwen_allow_anonymous_smoke and self.app_env.lower()=="development"
            and self.auth_mode.lower()=="local" and os.environ.get("VERCEL")!="1"
            and str(self.qwen_base_url).rstrip("/")==HOSTED_URL
        )
        return bool(self.qwen_base_url and (self.qwen_api_key.get_secret_value() or smoke_only)
                    and self.qwen_general_model.casefold()!=self.qwen_code_model.casefold()
                    and self.qwen_router_model.casefold()!=self.qwen_code_model.casefold()
                    and all("qwen" in model for model in ids))

    @property
    def qwen_headers(self) -> dict[str,str]:
        secret=self.qwen_api_key.get_secret_value()
        return {"Authorization":"Bearer "+secret} if secret else {}

    @property
    def qwen_completion_url(self) -> str:
        return str(self.qwen_base_url).rstrip("/") + "/chat/completions"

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
