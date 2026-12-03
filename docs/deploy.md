# Deploying Yamcha Corner (Ubuntu server)

The production flow: code is pushed from dev machines to GitHub, then the
server pulls, rebuilds, and restarts the app. The app and the BI API
(FastAPI, Person 4) both run behind PM2 and are exposed to the internet
only through the Cloudflare Tunnel.

```
GitHub (main) ──► Ubuntu server (PM2: next start + uvicorn bi-api) ──► Cloudflare Tunnel ──► domain
```

## One-time server setup

Run these on the Ubuntu server. Assumes Node 20+, git, and `cloudflared`
are already installed.

```bash
# 1. Clone the repo
sudo mkdir -p /opt/yamcha && sudo chown $USER /opt/yamcha
git clone https://github.com/<you>/Yamcha-Corner.git /opt/yamcha
cd /opt/yamcha

# 2. Environment — same values as your dev .env.local
cp .env.example .env.local
nano .env.local   # fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY

# 3. Install PM2 globally, build, and start both app + BI API
sudo npm install -g pm2
./scripts/deploy.sh   # npm ci, venv, build, pm2 start (app + bi-api)

# 4. Make PM2 survive reboots (run the command pm2 prints out)
pm2 startup
pm2 save
```

The app now listens on `http://localhost:3000`. **Do not open port 3000 in
the firewall** — the tunnel is the only public path.

### Point the Cloudflare Tunnel at the app

If the tunnel isn't routing yet, add an ingress rule so your hostname
forwards to the local app. With a config-file tunnel, edit
`/etc/cloudflared/config.yml` (or `~/.cloudflared/config.yml`):

```yaml
tunnel: <your-tunnel-id>
credentials-file: /etc/cloudflared/<your-tunnel-id>.json
ingress:
  - hostname: yamcha.yourdomain.com
    service: http://localhost:3000
  - service: http_status:404
```

Then `sudo systemctl restart cloudflared`. For a remotely-managed tunnel,
add the same hostname → `http://localhost:3000` mapping in the Cloudflare
Zero Trust dashboard instead.

## Deploying an update

From a dev machine: push to `main`. Then on the server:

```bash
cd /opt/yamcha && ./scripts/deploy.sh
```

The script pulls the latest `main`, reinstalls dependencies, rebuilds, and
restarts PM2. Expect ~10 seconds of downtime during the restart — fine for
the current stage.

## Manual commands

```bash
pm2 status           # is the app running?
pm2 logs yamcha       # tail application logs
pm2 restart yamcha    # restart without rebuilding
pm2 stop yamcha       # stop the app
```

## Troubleshooting

- **Build fails on the server (out of memory):** the build step is the
  memory-heavy part. Retry after stopping other processes, or build locally
  and copy `.next/` to the server (also copy `.next/standalone` if switching
  to output mode).
- **502/504 through the tunnel:** check `pm2 status` first — the app is
  probably down, the tunnel is just reporting it.
- **Env changes:** after editing `.env.local` on the server you must
  rebuild (`npm run build`) and restart, since env vars are inlined into
  the production build for `NEXT_PUBLIC_*` values.
