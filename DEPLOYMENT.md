# Saksham Deployment Guide

**Target:** Azure Linux VM + systemd + Caddy + DuckDNS

---

## 1. Create the Azure VM

Go to [portal.azure.com](https://portal.azure.com) → **Virtual machines** → **Create** → **Azure virtual machine**.

| Setting | Value |
|---|---|
| Resource group | Create new → `saksham-rg` |
| VM name | `saksham-vm` |
| Image | **Ubuntu Server 24.04 LTS** |
| Size | **Standard_B2s** (2 vCPU, 4 GB RAM) |
| Auth | **SSH public key** |
| Inbound ports | SSH (22), HTTP (80), HTTPS (443) |

### SSH key

```bash
ssh-keygen -t ed25519 -C "saksham" -f ~/.ssh/saksham_azure
cat ~/.ssh/saksham_azure.pub  # paste into Azure portal
```

Create the VM, then note its **Public IP** from the Overview page.

---

## 2. SSH in & run setup

```bash
ssh -i ~/.ssh/saksham_azure azureuser@<VM-PUBLIC-IP>
```

```bash
sudo apt-get update && sudo apt-get install -y git
sudo git clone https://github.com/YOUR_USERNAME/saksham.git /opt/saksham
cd /opt/saksham
sudo bash deploy/setup-azure-vps.sh
```

This installs Python, ffmpeg, Caddy, uv, sets up the venv, creates a systemd service, and copies the Caddy config.

---

## 3. Configure env vars

```bash
sudo nano /opt/saksham/.env
```

```env
GOOGLE_AI_STUDIO_API_KEY=key_1
GOOGLE_AI_STUDIO_API_KEY_2=key_2
GOOGLE_AI_STUDIO_API_KEY_3=key_3
GOOGLE_AI_STUDIO_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
ELEVENLABS_API_KEY=your_key
HF_TOKEN=your_token
CORS_ORIGINS=https://saksham-india.duckdns.org
WHISPER_MODEL_SIZE=small
```

---

## 4. Set up DuckDNS (free domain + SSL)

1. Go to [duckdns.org](https://duckdns.org), sign in, create a subdomain (e.g. `saksham-india.duckdns.org`), note your **token**
2. Enter your VM's public IP on the DuckDNS page, click **Update IP**
3. Set up auto-renewal on the VM:

```bash
sudo crontab -l 2>/dev/null; echo "*/5 * * * * curl -s 'https://www.duckdns.org/update?domains=saksham-india&token=YOUR_TOKEN&ip='" | sudo crontab -
```

---

## 5. Update Caddy config

```bash
sudo nano /etc/caddy/Caddyfile
```

```caddy
saksham-india.duckdns.org {
    reverse_proxy localhost:8000

    encode gzip zstd

    header Access-Control-Allow-Origin "https://saksham-india.duckdns.org"
    header Access-Control-Allow-Methods "GET, POST, OPTIONS"
    header Access-Control-Allow-Headers "*"
    header X-Content-Type-Options nosniff
}
```

```bash
sudo systemctl restart caddy
```

Caddy automatically provisions a Let's Encrypt SSL cert for the DuckDNS domain.

---

## 6. Start the backend

```bash
sudo systemctl start saksham
sudo systemctl enable saksham
```

Verify:

```bash
curl https://saksham-india.duckdns.org/health
# → {"status":"ok","supported_languages":{...}}
```

---

## 7. Build & serve the frontend

On your local machine:

```bash
cd frontend
export VITE_API_BASE=https://saksham-india.duckdns.org
npm ci && npm run build
```

Upload the built `frontend/dist/` folder to the VM:

```bash
scp -i ~/.ssh/saksham_azure -r frontend/dist azureuser@<VM-IP>:/opt/saksham/frontend/
```

Or add a static file server block in the Caddyfile to serve `frontend/dist` from a path. Simpler: deploy to **Cloudflare Pages** (free, no server needed):

```bash
npx wrangler pages deploy frontend/dist --project-name=saksham-frontend
```

Set `VITE_API_BASE=https://saksham-india.duckdns.org` in Cloudflare Pages env settings.

---

## 8. Updating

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
| Azure B2s VM (free credit) | $0 |
| DuckDNS | Free |
| SSL (Caddy / Let's Encrypt) | Free |
| Cloudflare Pages | Free |
| **Total** | **$0** |
