"""Configuration and settings for Saksham backend."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Application
    app_name: str = "Saksham"
    app_version: str = "0.1.0"
    debug: bool = False
    cors_origins: str = "*"

    # Paths
    project_root: Path = Path(__file__).resolve().parents[2]
    data_dir: Path = project_root / "data"
    uploads_dir: Path = data_dir / "uploads"
    outputs_dir: Path = data_dir / "outputs"
    qdrant_edge_dir: Path = project_root / "qdrant_edge_data"
    models_dir: Path = project_root / "models"
    prompts_dir: Path = project_root / "src" / "saksham" / "prompts"

    # Google AI Studio (3 rotating keys)
    google_ai_studio_api_key: str = ""
    google_ai_studio_api_key_2: str = ""
    google_ai_studio_api_key_3: str = ""
    google_ai_studio_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai/"

    # Local LiteRT-LM (runs on its own port, separate from the API server)
    litert_host: str = "http://localhost"
    litert_port: int = 8001
    litert_model: str = "gemma-4-E2B-it"
    use_local_litert: bool = True

    # Hugging Face
    hf_token: str = ""

    # Embedding model
    embedding_model: str = "litert-community/embeddinggemma-300m"
    fallback_embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"

    # ASR
    whisper_model_size: str = "small"  # tiny/base/small/medium/large-v3

    # ElevenLabs (primary TTS, falls back to edge-tts on rate limit)
    elevenlabs_api_key: str = ""

    # TTS voices (edge-tts fallback)
    tts_voices: dict = {
        "hi": "hi-IN-MadhurNeural",
        "te": "te-IN-MohanNeural",
        "bn": "bn-IN-BashkarNeural",
        "en": "en-US-AriaNeural",
    }

    # RAG
    vector_collection_name: str = "saksham_knowledge"
    vector_size: int = 768  # embeddinggemma-300m output dimension
    chunk_size: int = 1024
    chunk_overlap: int = 200
    top_k: int = 5

    # Supported languages for UI
    supported_languages: dict = {
        "hi": "Hindi",
        "te": "Telugu",
        "bn": "Bengali",
        "en": "English",
    }

    def ensure_dirs(self) -> None:
        """Create required directories if they don't exist."""
        for path in (
            self.uploads_dir,
            self.outputs_dir,
            self.qdrant_edge_dir,
            self.models_dir,
        ):
            path.mkdir(parents=True, exist_ok=True)

    @property
    def litert_base_url(self) -> str:
        return f"{self.litert_host}:{self.litert_port}/v1"


settings = Settings()
settings.ensure_dirs()
