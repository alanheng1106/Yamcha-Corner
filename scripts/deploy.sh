#!/usr/bin/env bash
# Deploys the latest main branch on the Ubuntu server.
# Usage: cd /opt/yamcha && ./scripts/deploy.sh
set -euo pipefail

cd "$(dirname "$0")/.."

echo "==> Pulling latest main..."
git fetch origin
git reset --hard origin/main

echo "==> Installing dependencies..."
npm ci

# BI API venv (first deploy creates it; idempotent afterwards)
if [ ! -d services/bi-api/venv ]; then
  echo "==> Creating BI API venv..."
  python3 -m venv services/bi-api/venv
fi
services/bi-api/venv/bin/pip install -q -r services/bi-api/requirements.txt

# BI API env: defaults to demo mode if the server has no .env yet
if [ ! -f services/bi-api/.env ]; then
  echo "==> No services/bi-api/.env found — writing DEMO_MODE=true default"
  printf 'DEMO_MODE=true\n' > services/bi-api/.env
fi

echo "==> Building..."
npm run build

echo "==> Restarting app + BI API..."
# Restarts the running processes, or starts them if PM2 has no record
# (e.g. after `pm2 delete` or a fresh clone).
pm2 restart yamcha yamcha-bi-api 2>/dev/null || pm2 start ecosystem.config.cjs
pm2 save

echo "==> Deployed."
pm2 status
