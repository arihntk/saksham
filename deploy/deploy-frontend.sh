#!/bin/bash
set -e

# Deploy Saksham frontend (Vite + React) to Cloudflare Pages
# Prerequisites: wrangler CLI logged in, VITE_API_BASE set to your API URL

echo "=== Deploying Saksham frontend to Cloudflare Pages ==="

# Warn if the API base still points at the placeholder domain
if [ -z "${VITE_API_BASE:-}" ]; then
    echo "⚠️  VITE_API_BASE is not set. The build will fall back to the"
    echo "   placeholder production URL in src/api/client.ts."
    echo "   Set it before building, e.g.:"
    echo "     export VITE_API_BASE=https://saksham-api.yourdomain.com"
    read -p "Continue anyway? (y/N) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        exit 1
    fi
fi

# Check if wrangler is installed
if ! command -v wrangler &> /dev/null; then
    echo "Installing wrangler..."
    npm install -g wrangler
fi

# Build the React app
echo "Building frontend..."
cd frontend
npm ci
npm run build
cd ..

# Deploy the build output
echo "Deploying to Cloudflare Pages..."
wrangler pages deploy frontend/dist --project-name=saksham-frontend

echo ""
echo "=== Frontend deployed ==="
echo "Update your Azure Caddyfile to allow the deployed Pages URL."
