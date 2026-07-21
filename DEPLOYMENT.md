# Saksham Deployment Guide

**Target platform:** Azure B2 Linux VPS + Cloudflare Pages

This guide covers the complete remote deployment of the Saksham backend (FastAPI) on an Azure B2s/B2ms Linux VM and the static frontend on Cloudflare Pages.

## Why Azure B2?

| VM Size | vCPU | RAM | Fit for Saksham |
|---|---|---|---|
| **B1s** | 1 | 1 GB | Tight; use `tiny` Whisper model only |
| **B2s** | 2 | 4 GB | ✅ Recommended; fits `small` Whisper + cloud Gemma 4 |
| **B2ms** | 2 | 8 GB | ✅ Comfortable; can also run LiteRT-LM E2B locally |

Railway free tier (500 MB RAM) is not reliable for this stack because:
- `faster-whisper` small model needs ~500–900 MB
- Video processing via ffmpeg spikes memory
- Qdrant Edge + embeddings need additional RAM

Azure B2s gives you enough RAM for the remote demo while keeping the cloud Gemma 4 inference path on NVIDIA/Google AI Studio.

---

## Prerequisites

- Azure account (free tier covers B2s for 12 months / 750 hours/month)
- Domain name (optional, recommended for HTTPS)
- Cloudflare account (for Pages deployment)
- API keys:
  - NVIDIA API key (`https://integrate.api.nvidia.com/v1`)
  - Google AI Studio API key
  - Hugging Face token (for gated `embeddinggemma-300m` model)

---

## Step 1: Create Azure Virtual Machine

1. Go to [Azure Portal](https://portal.azure.com) → **Virtual machines** → **Create** → **Azure virtual machine**.
2. Configure:
   - **Subscription / Resource group:** your choice
   - **Virtual machine name:** `saksham-vm`
   - **Region:** nearest to your users (e.g., India Central / South India)
   - **Image:** **Ubuntu Server 24.04 LTS** (or 22.04 LTS)
   - **Size:** **Standard_B2s** (2 vCPU, 4 GB RAM)
   - **Authentication type:** SSH public key (recommended)
   - **Username:** `azureuser` (or any)
   - **Inbound ports:** Allow **SSH (22)**, **HTTP (80)**, **HTTPS (443)**
3. Click **Review + create** and deploy.
4. After deployment, note the **Public IP address**.

---

## Step 2: Configure DNS (Optional)

In your DNS provider, create A records:

```
api.yourdomain.com    A    <Azure VM public IP>
```

For the frontend, Cloudflare Pages will give you a URL like `https://saksham-frontend.pages.dev`. You can optionally CNAME `saksham.yourdomain.com` to that Pages URL later.

If you don't have a domain, use the Azure VM public IP directly. Caddy will serve on HTTP port 80.

---

## Step 3: Run the VPS Setup Script

SSH into your VM:

```bash
ssh azureuser@<Azure-VM-Public-IP>
```

Clone the repository and run the setup script:

```bash
sudo apt-get update && sudo apt-get install -y git
sudo git clone https://github.com/YOUR_USERNAME/saksham.git /opt/saksham
cd /opt/saksham
sudo bash deploy/setup-azure-vps.sh
```

The script will:
- Install `git`, `curl`, `ffmpeg`, `python3`, `caddy`
- Install `uv` (modern Python package manager)
- Create the `saksham` service user
- Install the app in `/opt/saksham/.venv`
- Copy `deploy/saksham.service` to `/etc/systemd/system/`
- Copy `deploy/Caddyfile` to `/etc/caddy/Caddyfile`

---

## Step 4: Configure Environment Variables

```bash
sudo nano /opt/saksham/.env
```

Add real values:

```env
# Application
DEBUG=false
CORS_ORIGINS=https://saksham-frontend.pages.dev

# LLM providers
NVIDIA_API_KEY=your_nvidia_api_key_here
NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
GOOGLE_AI_STUDIO_API_KEY=your_google_ai_studio_key_here
GOOGLE_AI_STUDIO_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/

# Hugging Face (for gated embedding model)
HF_TOKEN=your_huggingface_token_here

# Embedding model
EMBEDDING_MODEL=litert-community/embeddinggemma-300m
FALLBACK_EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2

# ASR (small works on B2s; use tiny if you chose B1s)
WHISPER_MODEL_SIZE=small

# TTS voices
TTS_VOICES={"hi":"hi-IN-MadhurNeural","te":"te-IN-MohanNeural","bn":"bn-IN-BashkarNeural","en":"en-US-AriaNeural"}

# RAG
CHUNK_SIZE=512
CHUNK_OVERLAP=128
TOP_K=5
```

Save and exit.

---

## Step 5: Configure Caddy Reverse Proxy

Edit the Caddyfile:

```bash
sudo nano /etc/caddy/Caddyfile
```

For a domain:

```caddy
api.yourdomain.com {
    reverse_proxy localhost:8000

    encode gzip zstd

    header Access-Control-Allow-Origin "https://saksham-frontend.pages.dev"
    header Access-Control-Allow-Methods "GET, POST, OPTIONS"
    header Access-Control-Allow-Headers "*"

    header X-Content-Type-Options nosniff
    header X-Frame-Options DENY
}
```

For IP-only (no HTTPS):

```caddy
:80 {
    reverse_proxy localhost:8000
}
```

Restart Caddy:

```bash
sudo systemctl restart caddy
sudo systemctl status caddy
```

---

## Step 6: Start the Backend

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
# or
# curl http://<Azure-VM-Public-IP>/health
```

You should see:

```json
{"status":"ok","local_litert":{"available":false,...},"supported_languages":{"hi":"Hindi","te":"Telugu","bn":"Bengali","en":"English"}}
```

---

## Step 7: Deploy the Frontend to Cloudflare Pages

On your local machine:

### 1. Set the frontend API URL

The frontend is a Vite + React app. Configure the backend URL with the
`VITE_API_BASE` environment variable at build time:

```bash
export VITE_API_BASE="https://api.yourdomain.com"
```

Use the IP address if you don't have a domain:

```bash
export VITE_API_BASE="http://<Azure-VM-Public-IP>"
```

You can also copy `frontend/.env.example` to `frontend/.env` and set
`VITE_API_BASE` there.

### 2. Install wrangler and login

```bash
npm install -g wrangler
wrangler login
```

### 3. Build and deploy

```bash
cd frontend
npm ci
npm run build          # outputs to frontend/dist
cd ..
wrangler pages deploy frontend/dist --project-name=saksham-frontend
```

Or simply run `./deploy/deploy-frontend.sh`, which builds and deploys.

If you connect Cloudflare Pages to Git instead of deploying manually, set the
build command to `npm run build`, the build output directory to `dist`, the
root directory to `frontend`, and add `VITE_API_BASE` as an environment
variable in the Pages project settings.

Cloudflare will output the deployed URL, e.g.:

```
https://saksham-frontend.pages.dev
```

---

## Step 8: Update CORS Origin

After you know the Cloudflare Pages URL, update the backend CORS:

```bash
sudo nano /opt/saksham/.env
```

Set:

```env
CORS_ORIGINS=https://saksham-frontend.pages.dev
```

Also update `/etc/caddy/Caddyfile`:

```caddy
header Access-Control-Allow-Origin "https://saksham-frontend.pages.dev"
```

Then restart:

```bash
sudo systemctl restart saksham
sudo systemctl restart caddy
```

---

## Step 9: Verify End-to-End

1. Open the Cloudflare Pages URL in a browser.
2. Select a language from the dropdown (Hindi / Telugu / Bengali).
3. Test the **TTS endpoint** first to confirm backend connectivity:
   - Go to the **Doubt Solver** tab
   - Type "Hello student"
   - Click **Ask**
4. Test **PDF conversion** and **video dubbing**.

---

## Updating the Deployment

### Backend update after code changes

```bash
ssh azureuser@<Azure-VM-Public-IP>
cd /opt/saksham
sudo git pull
sudo -u saksham uv pip install -e ".[dev]"
sudo systemctl restart saksham
```

### Frontend update

```bash
# On your local machine
export VITE_API_BASE="https://api.yourdomain.com"   # if it changed
cd frontend && npm ci && npm run build && cd ..
wrangler pages deploy frontend/dist --project-name=saksham-frontend
```

---

## On-Device Demo (Local Laptop)

The Azure B2 VM runs the cloud-inference demo. For the on-device demo, run LiteRT-LM locally:

```bash
python scripts/download_models.py --model gemma-4-e2b

litert-lm serve \
  --from-huggingface-repo=litert-community/gemma-4-E2B-it-litert-lm \
  gemma-4-E2B-it.litertlm \
    --host=localhost --port=8001
```

Then set `USE_LOCAL_LITERT=true` in your local `.env` and run the backend locally.

---

## Troubleshooting

### 502 Bad Gateway

```bash
sudo systemctl status saksham
sudo journalctl -u saksham -n 50
```

### CORS errors in browser

- Check `CORS_ORIGINS` in `/opt/saksham/.env`
- Check Caddyfile `Access-Control-Allow-Origin` header
- Ensure the Cloudflare Pages URL is exactly matched

### HuggingFace gated model error

```bash
# Verify HF_TOKEN is set
grep HF_TOKEN /opt/saksham/.env
```

Also accept the license at https://huggingface.co/litert-community/embeddinggemma-300m

### Out of memory during video processing

- Azure B2s has 4 GB RAM; for long videos, pre-process them locally
- Use shorter demo clips
- Consider upgrading to B2ms (8 GB RAM)

### Caddy HTTPS not working

- Ensure port 443 is open in Azure NSG
- Ensure your domain's A record points to the VM IP
- Check Caddy logs: `sudo journalctl -u caddy -f`

---

## File Reference

| File | Purpose |
|---|---|
| `deploy/setup-azure-vps.sh` | One-shot bootstrap for the VM |
| `deploy/saksham.service` | systemd unit for the backend |
| `deploy/Caddyfile` | HTTPS reverse proxy + CORS headers |
| `deploy/deploy-frontend.sh` | Helper to deploy to Cloudflare Pages |
| `frontend/.env.example` | Frontend API URL (`VITE_API_BASE`) |
| `.env.example` | Required environment variables |
