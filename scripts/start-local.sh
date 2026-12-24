#!/usr/bin/env bash
# Run the local builder and private agent against a persistent development database.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
state="$HOME/.local/share/siren"
mkdir -p "$state"
if [[ ! -f "$state/db/PG_VERSION" ]]; then
  initdb -D "$state/db" --auth-local=peer --auth-host=reject >/dev/null
fi
if ! pg_ctl -D "$state/db" status >/dev/null; then
  pg_ctl -D "$state/db" -l "$state/postgres.log" -o "-k $state -h ''" start
fi
export DATABASE_URL="postgresql://$(id -un)@localhost/postgres?host=$(node -p 'encodeURIComponent(process.argv[1])' "$state")"
if [[ ! -f "$state/schema-ready-v4" ]]; then
  pnpm --filter @repo/db exec prisma db push --config prisma7.config.ts
  touch "$state/schema-ready-v4"
fi
for key in JWT_SECRET AGENT_SERVICE_KEY; do
  if [[ ! -s "$state/$key" ]]; then openssl rand -hex 32 > "$state/$key"; fi
  export "$key=$(cat "$state/$key")"
done
export AGENT_URL=http://127.0.0.1:8011
(cd apps/agent && exec uv run --locked uvicorn main:app --host 127.0.0.1 --port 8011) &
agent=$!
(cd apps/api && PORT=3002 exec node --env-file-if-exists=.env index.ts) &
api=$!
(
  unset AGENT_SERVICE_KEY JWT_SECRET DATABASE_URL AGENT_URL DEEPSEEK_API_KEY DEEPSEEK_API
  cd apps/web
  exec node_modules/.bin/next dev --hostname 127.0.0.1 --port 3001
) &
web=$!
trap 'kill "$agent" "$api" "$web" 2>/dev/null || true' EXIT
echo "Siren: http://localhost:3001"
wait -n
