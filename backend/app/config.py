from functools import lru_cache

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

    # Built React app served by FastAPI in production.
    static_dir: str = "../frontend/dist"


@lru_cache
def get_settings() -> Settings:
    return Settings()
