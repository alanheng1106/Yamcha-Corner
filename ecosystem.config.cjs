// PM2 process definitions for the Ubuntu server (docs/deploy.md).
// Both the Next.js app and the BI API (FastAPI, Person 4) run here so
// the analytics/forecast pages have a backend to call on the live site.
//
// The BI API reads services/bi-api/.env (DEMO_MODE, DATABASE_URL, ...).
// Next reads BI_API_URL from the repo root .env.local.
const path = require('node:path')

const biApiDir = path.join(__dirname, 'services', 'bi-api')

module.exports = {
  apps: [
    {
      name: 'yamcha',
      script: 'npm',
      args: 'run start',
      cwd: __dirname,
    },
    {
      // BI API (FastAPI, Person 4): the analytics/forecast pages call it
      // at BI_API_URL (default http://127.0.0.1:8000). Server-only: the
      // POSIX venv path targets Ubuntu; Windows devs run uvicorn
      // manually per services/bi-api/README.md.
      // cwd must be services/bi-api so `app.main` resolves — uvicorn
      // imports it relative to the working directory.
      name: 'yamcha-bi-api',
      script: path.join(biApiDir, 'venv', 'bin', 'python'),
      args: '-m uvicorn app.main:app --host 127.0.0.1 --port 8000',
      cwd: biApiDir,
      interpreter: 'none',
    },
  ],
}
