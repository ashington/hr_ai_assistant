from functools import lru_cache

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """All settings can be overridden with HR_* environment variables or backend/.env."""

    model_config = SettingsConfigDict(env_file=".env", env_prefix="HR_", extra="ignore")

    ollama_url: str = "http://localhost:11434"
    model: str = "qwen3:14b"
    num_ctx: int = 16384
    temperature: float = 0.2
    # qwen3 "thinks" by default, which is slow; False turns it off.
    # Models without a thinking mode (e.g. gemma3) are handled automatically.
    think: bool = False
    llm_concurrency: int = 2  # keep equal to OLLAMA_NUM_PARALLEL
    llm_timeout_s: int = 600

    # Empty = no access code (fine on localhost; set one before sharing a public link).
    access_code: str = ""

    max_upload_mb: int = 5
    max_files: int = 10
    min_text_chars: int = 50

    # Fit label thresholds on match % (Python decides the label, not the model).
    # match >= strong -> "Strong fit"; >= possible -> "Possible fit"; else "Not a fit".
    strong_fit_min_pct: float = Field(80, ge=0, le=100)
    possible_fit_min_pct: float = Field(60, ge=0, le=100)

    # Built React app served by FastAPI in production.
    static_dir: str = "../frontend/dist"

    @model_validator(mode="after")
    def _thresholds_ordered(self):
        if self.possible_fit_min_pct > self.strong_fit_min_pct:
            raise ValueError("HR_POSSIBLE_FIT_MIN_PCT must not exceed HR_STRONG_FIT_MIN_PCT")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
