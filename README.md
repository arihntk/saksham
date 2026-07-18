# Saksham 🎓

**Enabling rural India's education stack with Gemma 4 voice-to-voice translation.**

Saksham helps rural students understand English educational content by translating it into **Hindi, Telugu, and Bengali** while keeping technical keywords in English — preserving meaning and building bilingual fluency.

## Features

- **Video Lectures** — Dub YouTube or uploaded English videos into regional languages
- **Doubt Solver** — Voice/text Q&A grounded in uploaded knowledge sources using agentic RAG
- **Study Material** — Convert PDFs into hybrid original + translated references

## Tech Stack

| Component | Technology |
|---|---|
| Backend | Python 3.11, FastAPI, uv |
| Frontend | HTML, CSS, JS (Cloudflare Pages) |
| Core LLM | Gemma 4 (NVIDIA + Google AI Studio + local LiteRT-LM) |
| On-device LLM | LiteRT-LM with Gemma 4 E2B/E4B |
| Embeddings | `google/embeddinggemma-300m` |
| Vector DB | Qdrant Edge |
| Hybrid Search | Dense + BM25 + RRF |
| ASR | faster-whisper |
| TTS | edge-tts (free Microsoft voices) |
| Deployment | Railway (backend) + Cloudflare Pages (frontend) |

## Quick Start

### 1. Clone and setup

```bash
git clone <repo>
cd saksham
uv venv --python=3.11
source .venv/bin/activate
uv pip install -e ".[dev]"
```

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env with your NVIDIA and Google AI Studio keys
```

### 3. Run backend locally

```bash
uvicorn saksham.main:app --reload --host 0.0.0.0 --port 8000
```

### 4. Run frontend locally

Open `frontend/index.html` in a browser, or serve it:

```bash
python -m http.server 3000 --directory frontend
```

### 5. On-device inference (optional)

```bash
python scripts/download_models.py --model gemma-4-e2b
litert-lm serve \
  --from-huggingface-repo=litert-community/gemma-4-E2B-it-litert-lm \
  gemma-4-E2B-it.litertlm \
  --host=localhost --port=8000
```

The backend will automatically use the local LiteRT-LM server when healthy.

## API Endpoints

| Endpoint | Description |
|---|---|
| `POST /doubt/text` | Answer text doubt |
| `POST /doubt/voice` | Answer voice doubt with voice output |
| `POST /video/youtube` | Dub YouTube video |
| `POST /video/upload` | Dub uploaded video |
| `POST /study/convert` | Convert PDF to hybrid HTML |
| `POST /knowledge/ingest/pdf` | Ingest PDF into RAG |
| `POST /knowledge/ingest/text` | Ingest text into RAG |
| `POST /knowledge/search` | Hybrid search |
| `GET /health` | Health + local inference status |

## Deployment

### Backend on Railway

1. Push code to GitHub
2. Connect Railway project to GitHub repo
3. Add environment variables in Railway dashboard
4. Deploy

### Frontend on Cloudflare Pages

```bash
wrangler pages deploy frontend --project-name=saksham-frontend
```

Update `frontend/app.js` `API_BASE` to your Railway URL.

## License

Apache-2.0
