#!/bin/bash
# Levanta profly en tu computadora: base (Docker) + API + web.
#   bash dev.sh        →  http://localhost:3001
# Cortar con Ctrl+C.
set -euo pipefail
cd "$(dirname "$0")"

docker info >/dev/null 2>&1 || { echo "❌ Abrí Docker Desktop y volvé a correr: bash dev.sh"; exit 1; }

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Se creó .env a partir de .env.example (sirve tal cual para desarrollo)."
fi
eval "$(node scripts/env.js)"
case "$DATABASE_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "❌ .env apunta a una base que no es local: dev.sh no la toca."; exit 1 ;;
esac

export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
if command -v corepack >/dev/null; then PNPM="corepack pnpm"; else PNPM="npx -y pnpm@10.28.2"; fi

$PNPM install --frozen-lockfile
docker compose up -d db
for _ in $(seq 1 60); do docker exec profly-db pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1 && break; sleep 1; done
$PNPM --filter api exec prisma generate
$PNPM --filter api exec prisma migrate deploy

export NODE_ENV=development
export NEXT_PUBLIC_API_URL="http://localhost:$API_PORT/api"
export ALLOWED_ORIGINS="http://localhost:$WEB_PORT"
export FRONTEND_URL="http://localhost:$WEB_PORT"

trap 'kill 0' EXIT INT TERM
PORT="$API_PORT" $PNPM --filter api start:dev &
PORT="$WEB_PORT" $PNPM --filter web exec next dev -p "$WEB_PORT" &
echo
echo "👉 Abrí http://localhost:$WEB_PORT cuando termine de compilar."
wait
