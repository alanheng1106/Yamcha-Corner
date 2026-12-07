#!/usr/bin/env bash
# Deploys the latest main branch on the Ubuntu server.
# Usage: cd /opt/yamcha && ./scripts/deploy.sh
set -euo pipefail

cd "$(dirname "$0")/.."

# The git reset below can rewrite deploy.sh itself mid-run, and bash
# keeps executing the version it started from — the new logic would be
# silently skipped. If the pull changed this script, re-exec the new
# version exactly once.
SELF_HASH=$(sha256sum scripts/deploy.sh | cut -d' ' -f1)

echo "==> Pulling latest main..."
git fetch origin
git reset --hard origin/main

if [ "$(sha256sum scripts/deploy.sh | cut -d' ' -f1)" != "$SELF_HASH" ]; then
  echo "==> deploy.sh changed upstream — re-running the updated script"
  exec bash scripts/deploy.sh "$@"
fi

echo "==> Installing dependencies..."
npm ci

# BI API venv (first deploy creates it; idempotent afterwards).
# A venv without pip inside means a broken/partial creation (typical
# cause: missing python3-venv package on Ubuntu) — delete and recreate.
if [ ! -x services/bi-api/venv/bin/pip ]; then
  rm -rf services/bi-api/venv
  echo "==> Creating BI API venv..."
  python3 -m venv services/bi-api/venv || {
    echo "ERROR: python3 -m venv failed."
    echo "On Ubuntu, install it first: sudo apt install -y python3-venv"
    echo "Then re-run: ./scripts/deploy.sh"
    exit 1
  }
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
# Start any process PM2 doesn't know yet, then restart what changed.
# The BI API is deleted + recreated only when its code or ecosystem
# config changed, so PM2's restart counter (↺) stays meaningful and
# unchanged deploys don't bounce the process.
BI_HASH_FILE="/tmp/yamcha-bi-api-deploy-hash"
BI_HASH=$(find services/bi-api ecosystem.config.cjs -type f \
  ! -path "services/bi-api/venv/*" ! -path "services/bi-api/__pycache__/*" \
  ! -name "*.pyc" -print0 2>/dev/null | sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)

for proc in yamcha yamcha-bi-api; do
  pm2 describe "$proc" > /dev/null 2>&1 || pm2 start ecosystem.config.cjs --only "$proc"
done

if [ ! -f "$BI_HASH_FILE" ] || [ "$(cat "$BI_HASH_FILE")" != "$BI_HASH" ]; then
  echo "==> BI API changed — recreating it"
  pm2 delete yamcha-bi-api > /dev/null 2>&1 || true
  pm2 start ecosystem.config.cjs --only yamcha-bi-api
  printf '%s' "$BI_HASH" > "$BI_HASH_FILE"
else
  echo "==> BI API unchanged — leaving it running"
fi
pm2 restart yamcha 2>/dev/null || pm2 start ecosystem.config.cjs --only yamcha
pm2 save

# Verify the BI API actually came up before declaring success.
echo "==> Waiting for BI API health check..."
for i in $(seq 1 30); do
  if curl -sf http://127.0.0.1:8000/health > /dev/null; then
    echo "    BI API is healthy."
    break
  fi
  if [ "$i" -eq 30 ]; then
    echo "    WARNING: BI API health check failed after 30 attempts."
    echo "    Check: pm2 logs yamcha-bi-api --lines 50"
  fi
  sleep 2
done

# Warm the analytics caches BEFORE the site takes traffic: the first
# forecast request fits 33 ML models (~minutes); doing it here means
# no user ever sees a slow first page load. The disk cache makes this
# a no-op when the data has not changed since the last deploy.
if curl -sf http://127.0.0.1:8000/health > /dev/null; then
  echo "==> Warming analytics caches (forecast + summaries)..."
  echo "    (This can take a few minutes on a cold cache; it is skipped"
  echo "     automatically when the cached result is already current.)"
  for path in \
    "/api/bi/forecast/products?days=7" \
    "/api/bi/forecast/products?days=30" \
    "/api/bi/sales/summary" \
    "/api/bi/peak-hours" \
    "/api/bi/profit/summary" \
    "/api/bi/profit/forecast"; do
    echo "    warming $path"
    curl -s --max-time 900 -o /dev/null "http://127.0.0.1:8000$path" || true
  done
  echo "    Caches warm."
fi

echo "==> Deployed."
pm2 status
