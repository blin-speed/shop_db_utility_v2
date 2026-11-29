#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "=== Trayi Fashions (Tailor Shop v8) — Dev Setup & Launch ==="

for tool in docker python3 node npm; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Missing required tool: $tool" >&2
    exit 1
  fi
done

# 1. Postgres 16 in Docker
if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running. Please start Docker first and re-run ./start-dev.sh." >&2
  exit 1
fi
if ! docker ps -a --format '{{.Names}}' | grep -qx 'tailor-pg'; then
  echo "[1/4] Creating Postgres 16 container (tailor-pg)..."
  docker run -d --name tailor-pg -p 5432:5432 -e POSTGRES_PASSWORD=dev postgres:16 >/dev/null
elif ! docker ps --format '{{.Names}}' | grep -qx 'tailor-pg'; then
  echo "[1/4] Starting existing Postgres container (tailor-pg)..."
  docker start tailor-pg >/dev/null
else
  echo "[1/4] Postgres container (tailor-pg) is already running."
fi

for _ in $(seq 1 20); do
  if docker exec tailor-pg pg_isready -U postgres >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

if [ "$(docker exec tailor-pg psql -U postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname='app_worker'")" != "1" ]; then
  docker exec tailor-pg psql -U postgres -c "CREATE ROLE app_worker WITH LOGIN PASSWORD 'dev_worker';" >/dev/null
fi

for db in tailor_dev tailor_test; do
  if [ "$(docker exec tailor-pg psql -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'")" != "1" ]; then
    echo "    Creating database $db and loading schema..."
    docker exec tailor-pg psql -U postgres -c "CREATE DATABASE $db;" >/dev/null
    docker exec -i tailor-pg psql -U postgres -d "$db" -v ON_ERROR_STOP=1 < db/tailor_shop_v8.sql >/dev/null
    if [ "$db" = "tailor_dev" ]; then
      docker exec -i tailor-pg psql -U postgres -d tailor_dev -c "UPDATE shop_setting SET value = jsonb_set(value, '{name}', '\"Trayi Fashions\"'::jsonb) WHERE key = 'shop_contact';" >/dev/null
    fi
  fi
done

# 2. Backend setup
echo "[2/4] Setting up Python backend (api/)..."
if [ ! -f api/.env ]; then
  cp api/.env.example api/.env
fi

cd api
if [ ! -x .venv/bin/python ]; then
  if command -v uv >/dev/null 2>&1; then
    uv venv .venv
    uv pip install --python .venv/bin/python -e ".[dev]"
  else
    python3 -m venv .venv
    .venv/bin/python -m pip install --upgrade pip
    .venv/bin/python -m pip install -e ".[dev]"
  fi
fi
cd "$ROOT_DIR"

# 3. Frontend setup & build
echo "[3/4] Installing & building frontend (web/)..."
cd web
if [ ! -d node_modules ]; then
  npm install
fi
npm run build
cd "$ROOT_DIR"

# 4. Launch
echo "[4/4] Launching Trayi Fashions at http://localhost:8000 ..."
echo "    (Open http://localhost:8000, NOT 127.0.0.1, for WebAuthn passkeys)"
cd api
exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
