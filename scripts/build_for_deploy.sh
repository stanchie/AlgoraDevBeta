#!/usr/bin/env bash
# Build the frontend for production. Output: static/dist/
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/frontend"
npm ci
npm run build
echo "Frontend build output: $ROOT/static/dist"
