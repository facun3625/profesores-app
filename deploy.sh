#!/bin/bash
# Deploy de profly en el VPS. Correr desde la carpeta del proyecto:
#   bash deploy.sh
#
# Hace: git pull → instalar → backup de la base → migrar → compilar → reiniciar PM2.
# La primera vez también pasa del esquema viejo (todo en Docker) a PM2 sin perder datos.
set -euo pipefail
cd "$(dirname "$0")"

fail() { echo; echo "❌ $1" >&2; exit 1; }

[ -f .env ] || fail "Falta el archivo .env (copiá .env.example y completalo)."
command -v docker >/dev/null || fail "Docker no está instalado."
command -v pm2 >/dev/null || fail "PM2 no está instalado (npm install -g pm2)."
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>20||(a===20&&b>=9)?0:1)' \
  || fail "Se necesita Node 20.9 o superior (hay $(node -v))."

export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
if command -v corepack >/dev/null; then PNPM="corepack pnpm"; else PNPM="npx -y pnpm@10.28.2"; fi

# Por si el build anterior modificó este archivo y bloquea el pull
git checkout -- apps/web/tsconfig.json apps/web/next-env.d.ts 2>/dev/null || true

if [ "${PROFLY_PULLED:-}" != "1" ]; then
  echo "== git pull =="
  git pull origin main
  # Volver a ejecutarse por si el propio deploy.sh cambió en el pull
  PROFLY_PULLED=1 exec bash deploy.sh "$@"
fi

eval "$(node scripts/env.js)"
[ -n "${DB_PASSWORD:-}" ] || fail "Falta DB_PASSWORD en .env."
[ -n "${NEXT_PUBLIC_API_URL:-}" ] || fail "Falta NEXT_PUBLIC_API_URL en .env (ej: https://profly.com.ar/api)."

echo "== instalar dependencias =="
$PNPM install --frozen-lockfile --prod=false

echo "== base de datos =="
if docker inspect profly-db >/dev/null 2>&1; then
  # Seguridad: no crear una base vacía si el contenedor pertenece a otra carpeta
  current=$(docker inspect profly-db -f '{{ index .Config.Labels "com.docker.compose.project" }}')
  expected=$(docker compose config --format json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).name))')
  if [ -n "$current" ] && [ "$current" != "$expected" ]; then
    fail "El contenedor profly-db es del proyecto '$current' y esta carpeta es '$expected'. Corré el deploy desde la carpeta original para no perder los datos."
  fi
  docker start profly-db >/dev/null
  for _ in $(seq 1 30); do docker exec profly-db pg_isready -U "$DB_USER" >/dev/null 2>&1 && break; sleep 1; done

  echo "== backup =="
  mkdir -p backups && chmod 700 backups
  backup="backups/profly-$(date +%Y%m%d-%H%M%S).sql.gz"
  docker exec profly-db pg_dump -U "$DB_USER" "$DB_NAME" | gzip > "$backup"
  gzip -t "$backup" && [ -s "$backup" ] || fail "El backup salió mal: no se sigue."
  echo "Backup guardado en $backup"
  ls -1t backups/*.sql.gz | tail -n +15 | xargs -r rm -f
fi

# Crea el contenedor, o lo recrea para publicar el puerto local (los datos quedan en el volumen)
docker compose up -d db
for _ in $(seq 1 60); do docker exec profly-db pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1 && break; sleep 1; done

echo "== prisma generate + migrate deploy =="
$PNPM --filter api exec prisma generate
$PNPM --filter api exec prisma migrate deploy

echo "== compilar API =="
rm -f apps/api/tsconfig.build.tsbuildinfo
$PNPM --filter api build
[ -f apps/api/dist/main.js ] || fail "No se generó apps/api/dist/main.js"

echo "== compilar web (el sitio sigue arriba con la versión anterior) =="
rm -rf apps/web/.next-build apps/web/.next/types apps/web/.next/dev/types
NEXT_DIST_DIR=.next-build $PNPM --filter web build
git checkout -- apps/web/tsconfig.json apps/web/next-env.d.ts 2>/dev/null || true

echo "== reemplazar y reiniciar =="
# Primer deploy con PM2: apagar los contenedores viejos de API y web (liberan los puertos)
for old in profly-api profly-web; do
  if docker inspect "$old" >/dev/null 2>&1; then
    echo "Quitando contenedor viejo $old"
    docker rm -f "$old" >/dev/null
  fi
done
rm -rf apps/web/.next-old
[ -d apps/web/.next ] && mv apps/web/.next apps/web/.next-old
mv apps/web/.next-build apps/web/.next
pm2 startOrRestart ecosystem.config.js --update-env
pm2 save >/dev/null
rm -rf apps/web/.next-old

echo "== verificando =="
check() {
  for _ in $(seq 1 30); do
    code=$(curl -s -o /dev/null -w '%{http_code}' "$1" || true)
    [ "$code" = "$2" ] && { echo "✅ $3 responde"; return 0; }
    sleep 1
  done
  pm2 logs "$3" --lines 30 --nostream
  fail "$3 no responde (código $code). Revisá los logs de arriba."
}
check "http://127.0.0.1:$API_PORT/api/auth/me" 401 profly-api
check "http://127.0.0.1:$WEB_PORT/login" 200 profly-web

echo
echo "✅ Deploy terminado."
