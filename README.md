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
| Frontend | HTML, CSS, JS (Cloudflare Pages) |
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

Open `frontend/index.html` in a browser, or serve it:

```bash
python -m http.server 3000 --directory frontend
```

### 5. On-device inference (optional, for local demo)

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

## Deployment on Azure B2 Linux VPS + Cloudflare Pages

### Why Azure B2?

- **B2s (2 vCPU, 4 GB RAM)** is enough for the remote demo:
  - `faster-whisper` small model fits comfortably
  - `edge-tts` has minimal overhead
  - Cloud Gemma 4 via NVIDIA/Google AI Studio requires no local GPU
- Free Azure B1s/B2s for 12 months (750 hours/month)
- More reliable than Railway free tier for CPU/memory-heavy tasks

### Step 1: Create Azure VM

1. Go to [Azure Portal](https://portal.azure.com)
2. Create a **Virtual Machine**
   - OS: **Ubuntu Server 22.04 LTS** or **24.04 LTS**
   - Size: **B2s** (2 vCPU, 4 GB RAM) minimum; B2ms for headroom
   - Authentication: SSH public key (recommended)
   - Ports: Allow **HTTP (80)**, **HTTPS (443)**, and **SSH (22)**
3. Note the public IP address

### Step 2: Point your domain to Azure (optional but recommended)

1. In your DNS provider, create an A record:
   - `api.yourdomain.com` → Azure VM public IP
   - `saksham.yourdomain.com` → Cloudflare Pages URL (after Step 6)
2. If you don't have a domain, you can use the Azure IP directly (Caddy will use a self-signed cert)

### Step 3: Run the VPS setup script

SSH into your VM and run:

```bash
curl -fsSL https://raw.githubusercontent.com/YOUR_USERNAME/saksham/main/deploy/setup-azure-vps.sh | sudo bash
```

Or manually clone and run:

```bash
git clone https://github.com/YOUR_USERNAME/saksham.git /opt/saksham
cd /opt/saksham
sudo bash deploy/setup-azure-vps.sh
```

This script will:
- Install git, ffmpeg, python3, caddy
- Install uv
- Create the `saksham` user
- Clone the repository
- Install the app in a virtual environment
- Set up the systemd service
- Set up Caddy reverse proxy

### Step 4: Configure environment variables

Edit the environment file on the VPS:

```bash
sudo nano /opt/saksham/.env
```

Add your real keys:

```env
NVIDIA_API_KEY=your_nvidia_api_key
GOOGLE_AI_STUDIO_API_KEY=your_google_ai_studio_key
HF_TOKEN=your_huggingface_token
CORS_ORIGINS=https://saksham.pages.dev
```

### Step 5: Configure Caddy

Edit `/etc/caddy/Caddyfile`:

```
api.yourdomain.com {
    reverse_proxy localhost:8000
    encode gzip zstd
    header Access-Control-Allow-Origin "https://saksham.pages.dev"
    header Access-Control-Allow-Methods "GET, POST, OPTIONS"
    header Access-Control-Allow-Headers "*"
}
```

If using the Azure IP directly:

```
:80 {
    reverse_proxy localhost:8000
}
```

Restart Caddy:

```bash
sudo systemctl restart caddy
```

### Step 6: Start the backend

```bash
sudo systemctl start saksham
sudo systemctl enable saksham
sudo systemctl status saksham
```

View logs:

```bash
sudo journalctl -u saksham -f
```

Test the backend:

```bash
curl https://api.yourdomain.com/health
```

### Step 7: Deploy frontend to Cloudflare Pages

1. Update `frontend/config.js` with your Azure backend URL:

```javascript
window.API_BASE = "https://api.yourdomain.com";
```

2. Make sure you have wrangler installed and logged in:

```bash
npm install -g wrangler
wrangler login
```

3. Deploy:

```bash
wrangler pages deploy frontend --project-name=saksham-frontend
```

4. Note the Cloudflare Pages URL (e.g., `https://saksham-frontend.pages.dev`)

### Step 8: Update CORS

Make sure your Azure Caddyfile allows the Cloudflare Pages origin:

```
header Access-Control-Allow-Origin "https://saksham-frontend.pages.dev"
```

### Step 9: Verify end-to-end

1. Open the Cloudflare Pages URL
2. Select a language from the dropdown
3. Try the TTS endpoint to confirm backend connectivity
4. Upload a PDF or ask a doubt

### Updating the deployment

To update the backend after code changes:

```bash
ssh azure-vm
cd /opt/saksham
sudo git pull
sudo -u saksham uv pip install -e ".[dev]"
sudo systemctl restart saksham
```

To update the frontend:

```bash
# Update frontend/config.js if needed
wrangler pages deploy frontend --project-name=saksham-frontend
```

## Troubleshooting

### 502 Bad Gateway from Caddy

- Check if the backend is running: `sudo systemctl status saksham`
- Check backend logs: `sudo journalctl -u saksham -n 50`
- Verify Caddy can reach `localhost:8000`

### Out of memory during video processing

- Azure B2s has 4GB RAM; for long videos, process them locally and upload the output
- Or use shorter demo videos

### HuggingFace gated model error

- Ensure `HF_TOKEN` is set in `/opt/saksham/.env`
- Accept the Google license at https://huggingface.co/litert-community/embeddinggemma-300m

### CORS errors in browser

- Verify `CORS_ORIGINS` in `.env` matches your Cloudflare Pages URL
- Check Caddyfile headers

## License

Apache-2.0
