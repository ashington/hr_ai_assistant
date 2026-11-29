#!/usr/bin/env bash
# Builds the frontend (if needed) and starts the app on http://127.0.0.1:8000
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Check prerequisites with clear messages
command -v npm >/dev/null || { echo "Node.js/npm not found. Install it: brew install node"; exit 1; }
PY="${PYTHON:-python3}"
"$PY" -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null || {
  echo "Python 3.11+ is required (found: $("$PY" --version 2>&1)). Install it: brew install python@3.12"; exit 1; }

if [ ! -f "$ROOT/frontend/dist/index.html" ] || [ "${REBUILD:-0}" = "1" ]; then
  echo "Building frontend…"
  (cd "$ROOT/frontend" && npm ci --silent && npm run build)
fi

cd "$ROOT/backend"
if [ ! -d .venv ]; then
  "$PY" -m venv .venv
  .venv/bin/pip install -q -r requirements.txt
fi
exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
