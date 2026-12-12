#!/usr/bin/env bash
set -euo pipefail
repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_dir/backend"
NODE_ENV=development bun install --frozen-lockfile
bunx prisma generate
bun run build
if [[ "${CONTEXT:-}" == "production" ]]; then
  : "${DIRECT_DATABASE_URL:?Set the direct Neon URL for migrations}"
  # Never echo a connection string. Runtime uses the separate pooled URL.
  bunx prisma migrate deploy
fi
cd "$repo_dir/frontend"
NODE_ENV=development bun install --frozen-lockfile
bun run build
