#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

# Standalone Android (Termux) setup & launcher for Trayi Fashions (Galaxy A73 / S26 Ultra)
# Tip: Set Android Battery usage for Termux to "Unrestricted" so One UI does not sleep the server.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

export TZ="Asia/Kolkata"
export ANDROID_API_LEVEL=24
export PYO3_USE_ABI3_FORWARD_COMPATIBILITY=1
PGDATA="${PGDATA:-$HOME/tailor_pgdata}"

echo "=== Trayi Fashions — Android Termux Setup & Launch ==="

if [ ! -d "$HOME/storage/downloads" ] && [ ! -w "/storage/emulated/0/Download" ]; then
  echo "Tip: Run 'termux-setup-storage' once so DB backups save to Download/TrayiFashionsBackups."
fi

# 0. Check for git updates (non-fatal if offline)
WEB_NEEDS_BUILD="${WEB_NEEDS_BUILD:-0}"
WEB_NEEDS_INSTALL="${WEB_NEEDS_INSTALL:-0}"
API_NEEDS_INSTALL="${API_NEEDS_INSTALL:-0}"
if [ "${1:-}" != "--skip-update" ] && [ -d .git ] && command -v git >/dev/null 2>&1; then
  echo "[0/4] Checking for updates..."
  OLD_REV="$(git rev-parse HEAD 2>/dev/null || true)"
  if git fetch --quiet origin master 2>/dev/null; then
    REMOTE_REV="$(git rev-parse origin/master 2>/dev/null || true)"
    if [ -n "$OLD_REV" ] && [ -n "$REMOTE_REV" ] && [ "$OLD_REV" != "$REMOTE_REV" ]; then
      echo "    Update found. Pulling latest..."
      if git pull --ff-only origin master; then
        CHANGED="$(git diff --name-only "$OLD_REV" HEAD 2>/dev/null || true)"
        echo "$CHANGED" | grep -q '^web/package' && WEB_NEEDS_INSTALL=1
        echo "$CHANGED" | grep -q '^web/' && WEB_NEEDS_BUILD=1
        echo "$CHANGED" | grep -q '^api/pyproject.toml' && API_NEEDS_INSTALL=1
        if echo "$CHANGED" | grep -q '^start-termux.sh'; then
          echo "    start-termux.sh updated — restarting launcher..."
          export WEB_NEEDS_BUILD WEB_NEEDS_INSTALL API_NEEDS_INSTALL
          exec bash "$ROOT_DIR/start-termux.sh" --skip-update
        fi
      else
        echo "    Warning: fast-forward pull failed (local changes?); continuing with current version."
      fi
    else
      echo "    Already up to date."
    fi
  else
    echo "    Offline or remote unreachable; continuing with current version."
  fi
fi

# 1. Install Termux native packages only if missing
NEED_PKGS=""
command -v postgres >/dev/null 2>&1 || NEED_PKGS="$NEED_PKGS postgresql"
command -v python >/dev/null 2>&1   || NEED_PKGS="$NEED_PKGS python"
command -v node >/dev/null 2>&1     || NEED_PKGS="$NEED_PKGS nodejs-lts"
command -v clang >/dev/null 2>&1    || NEED_PKGS="$NEED_PKGS clang"
command -v rustc >/dev/null 2>&1    || NEED_PKGS="$NEED_PKGS rust"
command -v maturin >/dev/null 2>&1  || NEED_PKGS="$NEED_PKGS maturin"

if [ -n "$NEED_PKGS" ]; then
  echo "[1/4] Installing Termux packages:$NEED_PKGS ..."
  pkg update -y
  # shellcheck disable=SC2086
  pkg install -y $NEED_PKGS binutils libffi openssl python-cryptography
else
  echo "[1/4] Termux system packages already installed."
fi

# 2. Initialize & start local PostgreSQL
if [ ! -d "$PGDATA" ]; then
  echo "[2/4] Initializing PostgreSQL data directory at $PGDATA ..."
  initdb -D "$PGDATA" -U postgres --auth=trust >/dev/null
fi

if ! pg_isready -h 127.0.0.1 -p 5432 -U postgres >/dev/null 2>&1; then
  echo "[2/4] Starting PostgreSQL..."
  pg_ctl -D "$PGDATA" -l "$HOME/tailor_pg.log" -o "-p 5432 -k $PREFIX/tmp" start
  for _ in $(seq 1 15); do
    if pg_isready -h 127.0.0.1 -p 5432 -U postgres >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
fi

if [ "$(psql -h 127.0.0.1 -U postgres -d postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname='app_worker'")" != "1" ]; then
  psql -h 127.0.0.1 -U postgres -d postgres -c "CREATE ROLE app_worker WITH LOGIN PASSWORD 'dev_worker';" >/dev/null
fi

for db in tailor_dev tailor_test; do
  if [ "$(psql -h 127.0.0.1 -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'")" != "1" ]; then
    echo "    Creating database $db and loading schema..."
    psql -h 127.0.0.1 -U postgres -d postgres -c "CREATE DATABASE $db;" >/dev/null
    psql -h 127.0.0.1 -U postgres -d "$db" -v ON_ERROR_STOP=1 < db/tailor_shop_v8.sql >/dev/null
    if [ "$db" = "tailor_dev" ]; then
      psql -h 127.0.0.1 -U postgres -d tailor_dev -c "UPDATE shop_setting SET value = jsonb_set(value, '{name}', '\"Trayi Fashions\"'::jsonb) WHERE key = 'shop_contact';" >/dev/null
    fi
  fi
done

# 3. Backend Python venv
echo "[3/4] Checking Python backend (api/)..."
if [ ! -f api/.env ]; then
  cp api/.env.example api/.env
fi

cd api
if [ ! -x .venv/bin/python ]; then
  python -m venv --system-site-packages .venv
  .venv/bin/python -m pip install --upgrade pip setuptools wheel
  .venv/bin/python -m pip install --no-cache-dir -e ".[dev]"
elif [ "$API_NEEDS_INSTALL" -eq 1 ]; then
  echo "    Updating Python dependencies..."
  .venv/bin/python -m pip install --no-cache-dir -e ".[dev]"
fi
cd "$ROOT_DIR"

# 4. Frontend build
echo "[4/4] Checking frontend build (web/)..."
cd web
if [ ! -d node_modules ] || [ "$WEB_NEEDS_INSTALL" -eq 1 ]; then
  npm install
fi
if [ ! -d dist ] || [ "$WEB_NEEDS_BUILD" -eq 1 ]; then
  npm run build
fi
cd "$ROOT_DIR"

echo "Launching Trayi Fashions at http://localhost:8000 ..."
echo "Open http://localhost:8000 in Chrome on your phone (Add to Home Screen for PWA)."
cd api
exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
