# Saksham 🎓

**Enabling rural India's education stack with Gemma 4 voice-to-voice translation.**

Saksham helps rural students understand English educational content by translating it into **Hindi, Telugu, and Bengali** while keeping technical keywords in English — preserving meaning and building bilingual fluency.

## Features

- **Video Lectures** — Dub YouTube or uploaded English videos into regional languages
- **Doubt Solver** — Voice/text Q&A grounded in uploaded knowledge sources using agentic RAG
- **Study Material** — Convert PDFs into hybrid original + translated references

## Tech Stack

| Component | Technology |
|---|---|---|
| Backend | Python 3.11, FastAPI, uv |
| Frontend | React + TypeScript + Vite (Cloudflare Pages) |
| Core LLM | Gemma 4 (NVIDIA + Google AI Studio + local LiteRT-LM) |
| On-device LLM | LiteRT-LM with Gemma 4 E2B/E4B |
| Embeddings | `google/embeddinggemma-300m` |
| Vector DB | Qdrant Edge |
| Hybrid Search | Dense + BM25 + RRF |
| ASR | faster-whisper |
| TTS | edge-tts (free Microsoft voices) |
| Remote Deployment | Azure B2 Linux VPS + Caddy + Cloudflare Pages |

## Quick Start (Local Development)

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
# Edit .env with your NVIDIA, Google AI Studio, and Hugging Face tokens
```

### 3. Run backend locally

```bash
uvicorn saksham.main:app --reload --host 0.0.0.0 --port 8000
```

### 4. Run frontend locally

The frontend is a Vite + React app with hot module reload:

```bash
cd frontend
npm install
npm run dev
```

Vite serves the app at `http://localhost:5173` and reloads on save. It talks to
the backend at `http://localhost:8000` by default; override with `VITE_API_BASE`
(see `frontend/.env.example`).

### 5. On-device inference (optional, for local demo)

```bash
python scripts/download_models.py --model gemma-4-e2b
litert-lm serve \
  --from-huggingface-repo=litert-community/gemma-4-E2B-it-litert-lm \
  gemma-4-E2B-it.litertlm \
  --host=localhost --port=8001
```

The backend will automatically use the local LiteRT-LM server when healthy.

## API Endpoints

| Endpoint | Description |
|---|---|
| `POST /doubt/text` | Answer text doubt |
| `POST /doubt/voice` | Answer voice doubt with voice output |
| `POST /video/youtube` | Dub YouTube video |
| `POST /video/upload` | Dub uploaded video |
| `GET /video/stream/{job_id}` | Stream a dubbed video for browser playback |
| `GET /video/download/{job_id}` | Download a dubbed video |
| `POST /study/convert` | Convert PDF to hybrid HTML |
| `POST /knowledge/ingest/pdf` | Replace existing knowledge base and ingest PDF |
| `POST /knowledge/clear` | Clear all indexed knowledge chunks |
| `POST /knowledge/ingest/text` | Ingest text into RAG |
| `POST /knowledge/search` | Hybrid search |
| `GET /health` | Health + local inference status |

## Deployment

See the full step-by-step guide in **[DEPLOYMENT.md](DEPLOYMENT.md)**.

**Summary:**
- **Backend:** Azure B2 Linux VPS (Ubuntu 22.04/24.04) with Caddy + systemd
- **Frontend:** Cloudflare Pages
- **Why Azure B2:** The free-tier **B2ats_v2** (2 vCPU, 1 GiB RAM) runs the default `tiny` Whisper, `edge-tts`, Qdrant Edge with `all-MiniLM-L6-v2`, and cloud Gemma 4 inference. Upgrade to **B2s** (2 vCPU, 4 GiB RAM) if you want `faster-whisper small`, the larger `embeddinggemma-300m` model, or local LiteRT-LM.

Quick one-liner after creating the Azure VM:

```bash
ssh azureuser@<Azure-VM-IP>
sudo git clone https://github.com/YOUR_USERNAME/saksham.git /opt/saksham
cd /opt/saksham
sudo bash deploy/setup-azure-vps.sh
```

Then configure `/opt/saksham/.env`, set `VITE_API_BASE`, and deploy with `cd frontend && npm ci && npm run build && wrangler pages deploy dist`.

## Troubleshooting

See the **Troubleshooting** section in [DEPLOYMENT.md](DEPLOYMENT.md).

## License

Apache-2.0
