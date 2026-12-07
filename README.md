# Yamcha Corner

**Inventory, sales, food-waste & AI demand-forecasting workspace built for café and kitchen operations.**

Yamcha Corner combines a Next.js operations dashboard, Supabase PostgreSQL backend, a FastAPI Business Intelligence & ML forecasting service, and an AI chat assistant into a unified platform for tracking stock in real time, reducing food waste, and planning production.

---

## Features

### Overview & Daily Operations
- **Dashboard (`/dashboard`)**: Today's revenue, waste cost, and transaction count; 14-day sales and waste trends; actionable low-stock and expiring-soon alerts with one-click drill-downs into inventory; and workspace catalog summaries.
- **Products (`/products`)**: Manage menu items, categories, selling prices, and unit costs.
- **Recipes (`/recipes`)**: Map each dish to its raw ingredient quantities (`product_ingredients`) for accurate costing and stock deduction.
- **Inventory (`/inventory`)**: Track ingredient stock levels, reorder thresholds, expiry dates, suppliers, and full stock movement history (`stock_in`, `stock_out`, `adjustment`, `waste`, `sale`).
- **Food Waste (`/waste`)**: Log waste by dish or ingredient with reason tracking (`overproduction`, `expired`, `spoiled`, `preparation`, `other`) and RM cost calculation.
- **Purchasing (`/purchasing`)**: Monitor restock urgency and manage supplier purchase orders.
- **Expenses (`/expenses`)**: Record operating expenses across categories, track supplier invoices, and compare daily expenses against net profit.

### Intelligence & AI
- **AI Assistant (`/chat` & floating widget)**: Bilingual conversational assistant powered by an OpenAI-compatible endpoint with tool-calling access to live sales, forecasts, peak hours, stockouts, profit, inventory, waste, and expenses, plus vision/image attachment support.
- **Waste Prediction (`/waste-prediction`)**: Same-weekday historical waste modeling to anticipate overproduction and guide prep quantities.
- **Analytics (`/analytics`)**: Peak-hour distributions, top-selling products, 7-day product demand forecasts, stockout rankings, and 30-day profit outlooks from the BI API.
- **AI Forecast (`/forecast`)**: 30-day per-product demand forecasting where gradient-boosted ML (`scikit-learn`) competes against statistical Holt-Winters (`statsmodels`) via walk-forward validation.

### Platform Capabilities
- **Bilingual UI**: Full English (`en`) and Bahasa Melayu (`ms`) support via the header switcher or user menu.
- **Themes**: Light, Dark, and System theme support (`next-themes`).
- **Role-Based Access**: Supabase Auth + RLS supporting `owner`, `staff`, and `judge` profiles, with `proxy.ts` session refresh and unauthenticated route protection.
- **Malaysian Localization**: Currency formatted in `MYR` (`RM`) and time-series bucketing aligned to `Asia/Kuala_Lumpur`.

---

## Architecture

```text
┌──────────────────────────────────────────────────────────────────────┐
│                     Next.js 16 App (app/)                            │
│  App Router · Cache Components · shadcn/ui · Tailwind v4 · Recharts  │
└──────────────┬──────────────────────────┬────────────────────────────┘
               │                          │
               ▼                          ▼
┌──────────────────────────┐   ┌───────────────────────────────────────┐
│   Supabase (PostgreSQL)  │   │  BI API — FastAPI (services/bi-api)   │
│  Auth · RLS · Contract   │◄──┤  Forecasting · Peak Hours · Profit    │
│  Tables · Chat History   │   │  (Port 8000 · Optional DEMO_MODE)     │
└──────────────▲───────────┘   └───────────────────────────────────────┘
               │
┌──────────────┴───────────┐   ┌───────────────────────────────────────┐
│ Data-Gen (services/      │   │  AI Provider (OpenAI-compatible)      │
│ data-gen) — Optional     │   │  Chat completions · Tool calling      │
│ Synthetic F&B Simulator  │   │  Vision model support                 │
└──────────────────────────┘   └───────────────────────────────────────┘
```

---

## Tech Stack

- **Frontend / BFF**: Next.js `16.5` (Turbopack), React `19`, TypeScript `5`, Tailwind CSS v4, `@base-ui/react`, `shadcn/ui`, Recharts, `lucide-react`, `sonner`
- **Database & Auth**: Supabase (`@supabase/ssr`, `@supabase/supabase-js`), PostgreSQL
- **BI & ML Backend**: Python, FastAPI, Uvicorn, SQLAlchemy, Pandas, NumPy, `statsmodels`, `scikit-learn`
- **Process Management & Deployment**: PM2 (`ecosystem.config.cjs`), `scripts/deploy.sh`, Cloudflare Tunnel

---

## Project Structure

```text
.
├── app/
│   ├── (dashboard)/          # Authenticated modules (dashboard, inventory, waste, analytics, etc.)
│   ├── api/chat/             # Streaming AI chat route handler with tool execution
│   └── login/                # Split-screen authentication page & actions
├── components/
│   ├── bi/                   # Reusable Recharts components (area & bar charts)
│   ├── chat/                 # ChatPanel & FloatingChat widget
│   ├── i18n/                 # Client language provider
│   └── ui/                   # shadcn/ui primitives
├── docs/                     # Data contract, deployment guide, schema notes
├── hooks/                    # Chat & responsive viewport hooks
├── lib/
│   ├── ai/                   # LLM client & read-only BI/Supabase tools
│   ├── i18n/                 # Locale helpers & server dictionary loader
│   └── supabase/             # Browser/server clients & generated DB types
├── messages/                 # English (en.ts) & Bahasa Melayu (ms.ts) dictionaries
├── services/
│   ├── bi-api/               # FastAPI BI & ML forecasting service
│   └── data-gen/             # Synthetic F&B data generator CLI & control API
├── scripts/                  # Deployment & utility scripts
├── sql/                      # Modular SQL schema, functions & seed files
├── FULL_SCHEMA.sql           # Complete idempotent database schema
├── GRANTS.sql                # Anon/authenticated role grants
├── SEED_AND_CLEAN.sql        # Demo data cleanup & 45-day seed script
├── ecosystem.config.cjs      # PM2 config for Next.js + BI API
└── proxy.ts                  # Next.js 16 session refresh & auth redirect proxy
```

---

## Getting Started

### Prerequisites
- **Node.js** `20+` and `npm`
- **Python** `3` (`python3-venv` on Ubuntu for `services/bi-api` and `services/data-gen`)
- A **Supabase** project (cloud or self-hosted)

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/alanheng1106/Yamcha-Corner.git
cd Yamcha-Corner
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
cp .env.example .env.local
```

```env
# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_ANON_KEY

# BI API (services/bi-api)
BI_API_URL=http://127.0.0.1:8000

# AI Chat Assistant (OpenAI-compatible endpoint, server-side only)
AI_API_KEY=YOUR_API_KEY
AI_BASE_URL=YOUR_BASE_URL
AI_MODEL=ilmu-glm-5.3
```

### 3. Set Up the Database (Supabase)

1. Run [FULL_SCHEMA.sql](FULL_SCHEMA.sql) and [GRANTS.sql](GRANTS.sql) in the Supabase SQL Editor (or run `sql/01_schema.sql`, `sql/02_functions.sql`, and `sql/03_seed.sql`).
2. Optionally run [SEED_AND_CLEAN.sql](SEED_AND_CLEAN.sql) to populate 45 days of sample suppliers, ingredients, products, recipes, inventory, sales, and waste records.
3. Create an authenticated user in Supabase Auth and assign the `owner` role in `public.profiles` (see [NEW_SUPABASE_SETUP.md](NEW_SUPABASE_SETUP.md)).

### 4. Start the BI API (`services/bi-api`)

```bash
cd services/bi-api
python -m venv venv
# Windows: venv\Scripts\activate
# macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # Set DEMO_MODE=true for zero-DB demo data, or configure DATABASE_URL
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

BI API interactive docs are available at `http://localhost:8000/docs`.

### 5. Run the Next.js App

In the repository root:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — unauthenticated visitors are redirected to `/login`.

---

## Optional: Synthetic Data Generator (`services/data-gen`)

To backfill or stream realistic simulated F&B transactions (`data_source='simulated'`) without altering real rows:

```bash
cd services/data-gen
python -m venv venv
# Activate venv, install requirements.txt, and configure .env with DATABASE_URL
python -m gen backfill --days 150 --seed 42
python -m gen validate
```

See [services/data-gen/README.md](services/data-gen/README.md) for scenario knobs and the live control API.

---

## Scripts & Verification

### Web App
```bash
npm run dev       # Start Next.js dev server
npm run build     # Production build (Turbopack + Cache Components)
npm run start     # Start production server
npm run lint      # Run ESLint
```

### BI API Tests
```bash
cd services/bi-api
python -m pytest tests -q
```

---

## Production Deployment

The repository includes [ecosystem.config.cjs](ecosystem.config.cjs) and [scripts/deploy.sh](scripts/deploy.sh) for Ubuntu deployments behind PM2 (`yamcha` + `yamcha-bi-api`) and Cloudflare Tunnel. The deploy script pulls `main`, installs dependencies, builds Next.js, updates PM2 processes, and pre-warms BI forecast caches. See [docs/deploy.md](docs/deploy.md) for full server setup instructions.

---

## License

This project is licensed under the [MIT License](LICENSE).
