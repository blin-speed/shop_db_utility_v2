$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

Write-Host "=== Trayi Fashions (Tailor Shop v8) — Dev Setup & Launch ===" -ForegroundColor Cyan

# 1. Check required tools
foreach ($tool in @("docker", "python", "node", "npm")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Write-Error "Missing required tool: $tool. Please install it and re-run."
        exit 1
    }
}

# 2. Ensure Docker daemon & Postgres 16 container are running
docker info 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Error "Docker is not running. Please start Docker Desktop first and re-run .\start-dev.ps1."
    exit 1
}
$pgExists = docker ps -a --format "{{.Names}}" | Where-Object { $_ -eq "tailor-pg" }
if (-not $pgExists) {
    Write-Host "[1/4] Creating Postgres 16 container (tailor-pg)..." -ForegroundColor Yellow
    docker run -d --name tailor-pg -p 5432:5432 -e POSTGRES_PASSWORD=dev postgres:16 | Out-Null
} else {
    $pgRunning = docker ps --format "{{.Names}}" | Where-Object { $_ -eq "tailor-pg" }
    if (-not $pgRunning) {
        Write-Host "[1/4] Starting existing Postgres container (tailor-pg)..." -ForegroundColor Yellow
        docker start tailor-pg | Out-Null
    } else {
        Write-Host "[1/4] Postgres container (tailor-pg) is already running." -ForegroundColor Green
    }
}

# Wait for Postgres readiness
for ($i = 0; $i -lt 20; $i++) {
    docker exec tailor-pg pg_isready -U postgres 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Seconds 1
}

# Create role & databases if missing
$hasRole = docker exec tailor-pg psql -U postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname='app_worker'"
if ($hasRole.Trim() -ne "1") {
    docker exec tailor-pg psql -U postgres -c "CREATE ROLE app_worker WITH LOGIN PASSWORD 'dev_worker';" | Out-Null
}

foreach ($dbName in @("tailor_dev", "tailor_test")) {
    $hasDb = docker exec tailor-pg psql -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$dbName'"
    if ($hasDb.Trim() -ne "1") {
        Write-Host "    Creating database $dbName and loading schema..." -ForegroundColor Yellow
        docker exec tailor-pg psql -U postgres -c "CREATE DATABASE $dbName;" | Out-Null
        Get-Content "db\tailor_shop_v8.sql" -Raw | docker exec -i tailor-pg psql -U postgres -d $dbName -v ON_ERROR_STOP=1 | Out-Null
        if ($dbName -eq "tailor_dev") {
            'UPDATE shop_setting SET value = jsonb_set(value, ''{name}'', ''"Trayi Fashions"''::jsonb) WHERE key = ''shop_contact'';' | docker exec -i tailor-pg psql -U postgres -d tailor_dev | Out-Null
        }
    }
}

# 3. Backend setup (api/)
Write-Host "[2/4] Setting up Python backend (api/)..." -ForegroundColor Yellow
if (-not (Test-Path "api\.env")) {
    Copy-Item "api\.env.example" "api\.env"
    Write-Host "    Created api\.env from api\.env.example" -ForegroundColor Green
}

Set-Location "api"
if (-not (Test-Path ".venv\Scripts\python.exe")) {
    if (Get-Command uv -ErrorAction SilentlyContinue) {
        uv venv .venv
        uv pip install --python .venv\Scripts\python.exe -e ".[dev]"
    } else {
        python -m venv .venv
        .venv\Scripts\python.exe -m pip install --upgrade pip
        .venv\Scripts\python.exe -m pip install -e ".[dev]"
    }
}
Set-Location $RootDir

# 4. Frontend setup & build (web/)
Write-Host "[3/4] Installing & building frontend (web/)..." -ForegroundColor Yellow
Set-Location "web"
if (-not (Test-Path "node_modules")) {
    npm install
}
npm run build
Set-Location $RootDir

# 5. Launch server
Write-Host "[4/4] Launching Trayi Fashions at http://localhost:8000 ..." -ForegroundColor Green
Write-Host "    (Note: open http://localhost:8000, NOT 127.0.0.1, for WebAuthn passkeys)" -ForegroundColor Cyan
Set-Location "api"
.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000
