#!/bin/bash
set -e

# Saksham Azure B2 Linux VPS Setup Script
# Run this as root or with sudo on a fresh Ubuntu 22.04/24.04 VM

echo "=== Saksham Azure VPS Setup ==="

# Configuration
APP_DIR="/opt/saksham"
APP_USER="saksham"
SERVICE_NAME="saksham"

# Update system
echo "[1/10] Updating system packages..."
apt-get update
apt-get upgrade -y

# Install dependencies
echo "[2/10] Installing system dependencies..."
apt-get install -y \
    git \
    curl \
    wget \
    build-essential \
    ffmpeg \
    python3 \
    python3-pip \
    python3-venv \
    libsndfile1 \
    fonts-noto \
    caddy

# Install uv
echo "[3/10] Installing uv..."
curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"

# Create app user
echo "[4/10] Creating saksham user..."
useradd -r -s /bin/false -d "$APP_DIR" "$APP_USER" 2>/dev/null || true
mkdir -p "$APP_DIR"

# Clone repository
echo "[5/10] Cloning Saksham repository..."
# Replace with your actual repo URL
REPO_URL="https://github.com/YOUR_USERNAME/saksham.git"
if [ -d "$APP_DIR/.git" ]; then
    cd "$APP_DIR"
    git pull
else
    git clone "$REPO_URL" "$APP_DIR"
fi

chown -R "$APP_USER:$APP_USER" "$APP_DIR"

cd "$APP_DIR"

# Create virtual environment
echo "[6/10] Creating Python virtual environment..."
uv venv --python=3.11 .venv
chown -R "$APP_USER:$APP_USER" .venv

# Install app
echo "[7/10] Installing Saksham..."
sudo -u "$APP_USER" uv pip install -e ".[dev]"

# Create environment file
echo "[8/10] Creating environment file..."
if [ ! -f "$APP_DIR/.env" ]; then
    sudo -u "$APP_USER" cp "$APP_DIR/.env.example" "$APP_DIR/.env"
    echo "⚠️  Please edit $APP_DIR/.env and add your API keys!"
fi

# Create systemd service
echo "[9/10] Setting up systemd service..."
cp "$APP_DIR/deploy/saksham.service" /etc/systemd/system/saksham.service
sed -i "s|APP_DIR|$APP_DIR|g" /etc/systemd/system/saksham.service
systemctl daemon-reload
systemctl enable saksham

# Setup Caddy
echo "[10/10] Setting up Caddy reverse proxy..."
cp "$APP_DIR/deploy/Caddyfile" /etc/caddy/Caddyfile
sed -i "s|your-domain.com|saksham-api.example.com|g" /etc/caddy/Caddyfile
systemctl enable caddy
systemctl restart caddy

echo ""
echo "=== Setup complete ==="
echo "Next steps:"
echo "1. Edit $APP_DIR/.env with your API keys"
echo "2. Update /etc/caddy/Caddyfile with your domain"
echo "3. Start the service: sudo systemctl start saksham"
echo "4. Check status: sudo systemctl status saksham"
echo "5. View logs: sudo journalctl -u saksham -f"
