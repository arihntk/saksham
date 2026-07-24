# Saksham Deployment Guide

**Architecture:** Backend on Azure VM (systemd + Caddy) · Frontend on Cloudflare Pages

---

## Prerequisites

- Azure free account
- Cloudflare account
- DuckDNS token
- API keys (Google AI Studio x3, Hugging Face)

---

## 1. Create the Azure VM

[portal.azure.com](https://portal.azure.com) → **Virtual machines** → **Create** → **Azure virtual machine**

| Setting | Value |
|---|---|
| Resource group | Create new → `saksham-rg` |
| VM name | `saksham-vm` |
| Image | **Ubuntu Server 24.04 LTS** |
| Size | **Standard_B2ats_v2** (2 vCPU, 1 GiB RAM) — free tier eligible |
| Auth | **SSH public key** |
| Inbound ports | SSH (22), HTTP (80), HTTPS (443) |

> **RAM note:** 1 GiB is tight. The app uses `tiny` Whisper model and cloud LLM only (no local LiteRT-LM). Video dubbing is capped at 60s. Expect ~500 MB free after OS + services.

Generate a key if needed:

```bash
ssh-keygen -t ed25519 -C "saksham" -f ~/.ssh/saksham_azure
cat ~/.ssh/saksham_azure.pub  # paste into Azure portal
```

Note the **Public IP** from the Overview page after creation.

---

## 2. Set up DuckDNS

1. Go to [duckdns.org](https://duckdns.org), sign in, create a subdomain (e.g. `saksham-india.duckdns.org`), note your **token**
2. Enter your VM's public IP on the DuckDNS page, click **Update IP**

---

## 3. SSH in and set up the backend

```bash
ssh -i ~/.ssh/saksham_azure azureuser@<VM-IP>
```

```bash
sudo apt-get update && sudo apt-get install -y git
sudo git clone https://github.com/YOUR_USERNAME/saksham.git /opt/saksham
cd /opt/saksham
sudo bash deploy/setup-azure-vps.sh
```

This installs Python, ffmpeg, Caddy, uv, creates the venv, sets up systemd, and configures Caddy.

### Configure env vars

```bash
sudo nano /opt/saksham/.env
```

```env
GOOGLE_AI_STUDIO_API_KEY=key_1
GOOGLE_AI_STUDIO_API_KEY_2=key_2
GOOGLE_AI_STUDIO_API_KEY_3=key_3
GOOGLE_AI_STUDIO_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
HF_TOKEN=your_token
CORS_ORIGINS=https://saksham-india.duckdns.org
WHISPER_MODEL_SIZE=tiny
```

### Configure Caddy

```bash
sudo nano /etc/caddy/Caddyfile
```

```caddy
saksham-india.duckdns.org {
    reverse_proxy localhost:8000

    encode gzip zstd

    header Access-Control-Allow-Origin "https://saksham-frontend.pages.dev"
    header Access-Control-Allow-Methods "GET, POST, OPTIONS"
    header Access-Control-Allow-Headers "*"
    header X-Content-Type-Options nosniff
}
```

### Set up DuckDNS auto-renewal

```bash
sudo crontab -l 2>/dev/null; echo "*/5 * * * * curl -s 'https://www.duckdns.org/update?domains=saksham-india&token=YOUR_TOKEN&ip='" | sudo crontab -
```

### Start the backend

```bash
sudo systemctl restart caddy
sudo systemctl start saksham
sudo systemctl enable saksham
```

Verify:

```bash
curl https://saksham-india.duckdns.org/health
# → {"status":"ok","supported_languages":{...}}
```

---

## 4. Deploy the frontend to Cloudflare Pages

On your local machine:

```bash
# Build with the backend API URL
export VITE_API_BASE=https://saksham-india.duckdns.org

# Build and deploy
cd frontend
npm ci
npm run build
npx wrangler pages deploy dist --project-name=saksham-frontend
```

Cloudflare outputs the URL, e.g. `https://saksham-frontend.pages.dev`.

---

## 5. Updating

### Frontend

```bash
cd frontend
export VITE_API_BASE=https://saksham-india.duckdns.org
npm ci && npm run build
npx wrangler pages deploy dist --project-name=saksham-frontend
```

### Backend

```bash
ssh -i ~/.ssh/saksham_azure azureuser@<VM-IP>
cd /opt/saksham
sudo git pull
sudo -u saksham uv pip install --system -e ".[dev]"
sudo systemctl restart saksham
```

---

## Cost

| Item | Cost |
|---|---|
| Azure B2ats_v2 VM (free tier) | $0 |
| DuckDNS | Free |
| SSL (Caddy / Let's Encrypt) | Free |
| Cloudflare Pages | Free |
| **Total** | **$0** |
