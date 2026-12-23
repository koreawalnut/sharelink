"""애플리케이션 환경 설정."""

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ai_provider: str = "auto"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"

    app_host: str = "127.0.0.1"
    app_port: int = 8000

    default_disclosure: str = (
        "이 포스팅은 토스 쉐어링크 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다."
    )

    # Phase 2: Toss ShareLink Open API
    toss_access_key: str = ""
    toss_secret_key: str = ""
    toss_openapi_base_url: str = "https://sharelink.toss.im/openapi"

    max_image_count: int = 10
    max_image_size_mb: int = 15
    naver_image_max_width: int = 1200

    @property
    def data_dir(self) -> Path:
        return BASE_DIR / "data"

    @property
    def uploads_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "sharelink.db"

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.uploads_dir.mkdir(parents=True, exist_ok=True)

    def resolved_ai_provider(self, requested: str | None = None) -> str:
        choice = (requested or self.ai_provider or "auto").strip().lower()
        if choice == "demo":
            return "demo"
        if choice == "gemini":
            return "gemini" if self.gemini_api_key else "demo"
        if choice == "openai":
            return "openai" if self.openai_api_key else "demo"
        # auto
        if self.gemini_api_key:
            return "gemini"
        if self.openai_api_key:
            return "openai"
        return "demo"


settings = Settings()
