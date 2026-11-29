# Trayi Fashions — Tailor Shop System (v8)

Full-stack boutique management system built on PostgreSQL 16, FastAPI (`psycopg` 3, no ORM), and React 18 (Vite, TanStack Query, pure Metro CSS).

## Quick Start (Development with Docker)

### Prerequisites
- Docker (running)
- Python 3.12+ (optionally `uv`)
- Node.js 18+ & npm

### Windows (PowerShell)
```powershell
.\start-dev.ps1
```

### macOS / Linux
```bash
chmod +x start-dev.sh
./start-dev.sh
```

### Android Phone Standalone (Termux — Galaxy A73 / S26 Ultra)
```bash
chmod +x start-termux.sh
./start-termux.sh
```
*(Install Termux from F-Droid/GitHub, set Termux Battery to **Unrestricted**, then open `http://localhost:8000` in Chrome and **Add to Home Screen**.)*

The script automatically:
1. Starts `tailor-pg` (`postgres:16` on port `5432`), creates `app_worker`, `tailor_dev`, and `tailor_test`, and loads `db/tailor_shop_v8.sql`.
2. Creates `api/.env` from `api/.env.example` (if missing) and sets up `api/.venv`.
3. Installs `web/node_modules` (if missing) and builds `web/dist`.
4. Starts FastAPI + single-origin SPA on **`http://localhost:8000`**.

> **Important:** Open `http://localhost:8000` (not `127.0.0.1:8000`) so browser WebAuthn passkeys work.

## Running Tests
```powershell
# Database scenarios
Get-Content db\tests\db_scenarios.sql -Raw | docker exec -i tailor-pg psql -U postgres -d tailor_test -v ON_ERROR_STOP=1

# Backend API suite (against tailor_test)
cd api
.venv\Scripts\python.exe -m pytest tests -v

# Frontend lint & unit tests
cd web
npm run lint
npm run test
```
