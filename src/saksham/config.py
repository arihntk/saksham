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
    # Default to false so a 1GB Azure B2ats_v2 VM does not OOM-kill the service.
    # Set to true only when running the separate LiteRT-LM server on :8001.
    use_local_litert: bool = False

    # Hugging Face
    hf_token: str = ""

    # Embedding model
    # Default to the lightweight MiniLM model so low-RAM deployments work out of
    # the box. Override to embeddinggemma-300m (and VECTOR_SIZE=768) on 4GB+ VMs.
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    fallback_embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"

    # YouTube downloads (yt-dlp)
    # Path to a Netscape-format cookie file exported from a signed-in browser.
    # YouTube blocks cloud/VPS IPs as bots; cookies usually bypass this.
    youtube_cookie_file: Path | None = None

    # YouTube anti-bot tokens. Extract both from your browser's YouTube requests
    # (po_token from /youtubei/v1/player request payload, visitor_data from the
    # request headers or cookies). They are usually required alongside cookies.
    youtube_po_token: str = ""
    youtube_visitor_data: str = ""

    # Fallback public Piped / Invidious instances used when yt-dlp is blocked.
    # These are shared public proxies; reliability varies.
    piped_instances: list[str] = [
        "https://pipedapi.kavin.rocks",
        "https://api.piped.projectadmin.net",
        "https://pipedapi.moomoo.me",
    ]
    invidious_instances: list[str] = [
        "https://invidious.nerdvpn.de",
        "https://invidious.f5.si",
        "https://inv.nadeko.net",
        "https://invidious.tiekoetter.com",
        "https://yt.chocolatemoo53.com",
        "https://inv.zoomerville.com",
        "https://vid.puffyan.us",
        "https://y.com.sb",
        "https://iv.nboeck.de",
    ]

    # ASR
    whisper_model_size: str = "tiny"  # tiny/base/small/medium/large-v3

    # TTS voices
    tts_voices: dict = {
        "hi": "hi-IN-MadhurNeural",
        "te": "te-IN-MohanNeural",
        "bn": "bn-IN-BashkarNeural",
        "en": "en-US-AriaNeural",
    }

    # RAG
    vector_collection_name: str = "saksham_knowledge"
    # all-MiniLM-L6-v2 output dimension. Use 768 for embeddinggemma-300m.
    vector_size: int = 384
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
