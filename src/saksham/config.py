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
    # Disable video processing for low-resource hosts (e.g. Render free tier 0.1 vCPU).
    disable_video_processing: bool = False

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

    # Groq (OpenAI-compatible API; useful when Google AI Studio is region-blocked)
    groq_api_key: str = ""
    groq_base_url: str = "https://api.groq.com/openai/v1/"
    groq_model: str = "openai/gpt-oss-120b"

    # OpenRouter (OpenAI-compatible API; alternative when Google AI Studio is blocked)
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1/"
    openrouter_model: str = "openai/gpt-oss-120b"

    # Local LiteRT-LM (runs on its own port, separate from the API server)
    litert_host: str = "http://localhost"
    litert_port: int = 8001
    litert_model: str = "gemma-4-E2B-it"
    # Default to false so a 1GB Azure B2ats_v2 VM does not OOM-kill the service.
    # Set to true only when running the separate LiteRT-LM server on :8001.
    use_local_litert: bool = False

    # Hugging Face (only used for local embedding fallback)
    hf_token: str = ""

    # Embedding model
    # Render/Railway free tier: use Azure OpenAI embeddings to avoid PyTorch RAM.
    # Local fallback: sentence-transformers/all-MiniLM-L6-v2 (requires PyTorch).
    embedding_model: str = "azure-openai"
    fallback_embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"

    # Azure OpenAI embeddings (primary for free-tier deployments)
    azure_openai_api_key: str = ""
    azure_openai_endpoint: str = ""  # e.g. https://my-resource.openai.azure.com/
    azure_openai_embedding_deployment: str = ""  # e.g. text-embedding-3-small
    azure_openai_api_version: str = "2023-05-15"

    # Azure Speech-to-Text (replaces local faster-whisper)
    azure_speech_key: str = ""
    azure_speech_region: str = ""  # e.g. eastus, westeurope

    # YouTube downloads (yt-dlp)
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

    # Local ASR fallback (kept for backward compatibility, disabled on free tier)
    whisper_model_size: str = "tiny"

    # TTS voices
    tts_voices: dict = {
        "hi": "hi-IN-MadhurNeural",
        "te": "te-IN-MohanNeural",
        "bn": "bn-IN-BashkarNeural",
        "en": "en-US-AriaNeural",
    }

    # RAG
    vector_collection_name: str = "saksham_knowledge"
    # Azure OpenAI text-embedding-3-small is 1536d. Use 384 for all-MiniLM-L6-v2
    # and 768 for embeddinggemma-300m. Keep this in sync with the embedding model.
    vector_size: int = 1536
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
