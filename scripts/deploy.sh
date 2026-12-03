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

echo "==> Building..."
npm run build

echo "==> Restarting app..."
# Restarts the running app, or starts it if PM2 has no record of it
# (e.g. after `pm2 delete` or a fresh clone).
pm2 restart yamcha 2>/dev/null || pm2 start npm --name yamcha -- run start
pm2 save

echo "==> Deployed."
pm2 status
