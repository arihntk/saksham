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
# Your Cloudflare Pages frontend URL, not the backend domain
CORS_ORIGINS=https://saksham-india.pages.dev

# 1GB RAM settings (keep local inference disabled)
USE_LOCAL_LITERT=false
EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2
VECTOR_SIZE=384
WHISPER_MODEL_SIZE=tiny

# YouTube downloads (only needed if you use /video/youtube)
# Export cookies from a signed-in browser and upload to the VM.
YOUTUBE_COOKIE_FILE=/opt/saksham/youtube_cookies.txt
```

### Configure Caddy

```bash
sudo nano /etc/caddy/Caddyfile
```

```caddy
saksham-india.duckdns.org {
    reverse_proxy localhost:8000

    encode gzip zstd

    header Access-Control-Allow-Origin "https://saksham-india.pages.dev"
    header Access-Control-Allow-Methods "GET, POST, OPTIONS"
    header Access-Control-Allow-Headers "*"
    header X-Content-Type-Options nosniff
}
```

### Set up DuckDNS auto-renewal

```bash
sudo crontab -l 2>/dev/null; echo "*/5 * * * * curl -s 'https://www.duckdns.org/update?domains=saksham-india&token=YOUR_TOKEN&ip='" | sudo crontab -
```

### Add swap (recommended for 1GB RAM)

A 1GB VM can OOM-kill Python when loading models. Add a swapfile before starting the service:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
sudo swapon --show
```

Make it persistent across reboots:

```bash
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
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
npx wrangler pages deploy dist --project-name=saksham-india
```

Cloudflare outputs the URL, e.g. `https://saksham-india.pages.dev`.

---

## 5. Troubleshooting

### `systemctl status saksham` shows `code=killed, status=9/KILL`

This is almost always the Linux OOM killer on a 1GB VM. The Python process spikes memory while loading the embedding model or Whisper and is killed before it can finish startup.

Fix on the VM:

```bash
# 1. Add swap if you haven't already
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile

# 2. Disable local LiteRT-LM and use the smaller embedding model
sudo nano /opt/saksham/.env
# Set:
#   USE_LOCAL_LITERT=false
#   EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2
#   VECTOR_SIZE=384
#   WHISPER_MODEL_SIZE=tiny

# 3. Recreate the Qdrant shard because the vector dimension changed
sudo rm -rf /opt/saksham/qdrant_edge_data

# 4. Restart
sudo systemctl daemon-reload
sudo systemctl restart saksham
sudo journalctl -u saksham -f
```

### YouTube download fails with "Sign in to confirm you're not a bot"

YouTube blocks cloud/VPS IP addresses as bots. You need to provide cookies from a signed-in browser.

1. Install the **"Get cookies.txt LOCALLY"** extension in Chrome/Edge/Firefox on your local machine.
2. Go to [youtube.com](https://youtube.com) and make sure you are signed in.
3. Click the extension → **Export** → save as `youtube_cookies.txt`.
4. Upload the file to the VM:
   ```bash
   scp -i ~/.ssh/saksham_azure youtube_cookies.txt azureuser@<VM-IP>:/tmp/
   ssh -i ~/.ssh/saksham_azure azureuser@<VM-IP>
   sudo mv /tmp/youtube_cookies.txt /opt/saksham/youtube_cookies.txt
   sudo chown saksham:saksham /opt/saksham/youtube_cookies.txt
   sudo chmod 600 /opt/saksham/youtube_cookies.txt
   ```
5. Set in `/opt/saksham/.env`:
   ```env
   YOUTUBE_COOKIE_FILE=/opt/saksham/youtube_cookies.txt
   ```
6. Restart the backend:
   ```bash
   sudo systemctl restart saksham
   ```

Cookies expire periodically, so you may need to re-export them every few weeks.

If cookies are not configured or expire, the backend automatically falls back to public **Piped** and **Invidious** instances. These are shared proxies, so reliability varies. You can override the instance lists in `/opt/saksham/.env`:

```env
PIPED_INSTANCES=https://pipedapi.kavin.rocks,https://api.piped.projectadmin.net
INVIDIOUS_INSTANCES=https://vid.puffyan.us,https://y.com.sb
```

### YouTube still fails with cookies: add `po_token` and `visitor_data`

YouTube increasingly requires two extra tokens in addition to cookies, especially from cloud/VPS IPs.

Extract them from your browser:

1. Open [youtube.com](https://youtube.com) in Chrome/Edge and sign in.
2. Open **Developer Tools** (`F12`) → **Network** tab.
3. Search for `player` and play any video.
4. Click the `player` request (URL contains `/youtubei/v1/player`).
   - In the **Request Payload**, find `serviceIntegrityDimensions.poToken`. Copy the value → `YOUTUBE_PO_TOKEN`.
   - In the **Request Headers**, find `X-Goog-Visitor-Id`. Copy the value → `YOUTUBE_VISITOR_DATA`.
5. Add both to `/opt/saksham/.env`:
   ```env
   YOUTUBE_PO_TOKEN=your_po_token
   YOUTUBE_VISITOR_DATA=your_visitor_data
   ```
6. Restart:
   ```bash
   sudo systemctl restart saksham
   ```

These tokens rotate occasionally, so you may need to refresh them.

### `curl https://<domain>/health` hangs or returns nothing

1. Check the service is stable (not in a crash loop):
   ```bash
   sudo systemctl status saksham
   ```
   If you see repeated `status=9/KILL`, follow the OOM fix above.

2. Check Caddy can reach the backend:
   ```bash
   sudo journalctl -u caddy -f
   curl -v http://localhost:8000/health
   ```

3. If the backend runs but the public URL hangs, verify DuckDNS points to the VM's current public IP and that ports 80/443 are open in the Azure NSG.

### `systemctl` shows thousands of restarts

The service is crashing faster than systemd can recover. Stop the restart storm:

```bash
sudo systemctl stop saksham
sudo systemctl disable saksham
# Apply the OOM fix above, then re-enable and start
sudo systemctl enable saksham
sudo systemctl start saksham
```

## 6. Updating

### Frontend

```bash
cd frontend
export VITE_API_BASE=https://saksham-india.duckdns.org
npm ci && npm run build
npx wrangler pages deploy dist --project-name=saksham-india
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
