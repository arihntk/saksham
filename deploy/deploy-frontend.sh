#!/bin/bash
set -e

# Deploy Saksham frontend to Cloudflare Pages
# Prerequisites: wrangler CLI logged in, frontend/config.js updated

echo "=== Deploying Saksham frontend to Cloudflare Pages ==="

# Check if config.js is updated
if grep -q "saksham-api.example.com" frontend/config.js; then
    echo "⚠️  WARNING: frontend/config.js still uses the placeholder API URL"
    echo "Please update it to your Azure VPS domain before deploying."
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

# Deploy
echo "Deploying to Cloudflare Pages..."
wrangler pages deploy frontend --project-name=saksham-frontend

echo ""
echo "=== Frontend deployed ==="
echo "Update your Azure Caddyfile to allow the deployed Pages URL."
