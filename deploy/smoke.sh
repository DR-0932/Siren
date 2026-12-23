#!/usr/bin/env bash
# Exercise the production images in an isolated project with no provider credentials.
set -euo pipefail
cd "$(dirname "$0")"
export TEST_PASSWORD="$(openssl rand -hex 24)"
export DATABASE_URL="postgresql://postgres:$TEST_PASSWORD@database:5432/smoke"
export AGENT_SERVICE_KEY="$(openssl rand -hex 32)"
export JWT_SECRET="$(openssl rand -hex 32)"
export DEEPSEEK_API_KEY=offline PUBLIC_ORIGIN=http://localhost:3001 API_PORT=0
export GOOGLE_CLIENT_ID='' GOOGLE_CLIENT_SECRET='' RESEND_API_KEY='' REMINDER_FROM=''
project="siren-smoke-$(openssl rand -hex 6)"

# Always target the new temporary project, regardless of local Compose settings.
function smoke_compose() {
  docker compose --env-file /dev/null -p "$project" -f compose.yaml -f compose.test.yaml "$@"
}

trap 'smoke_compose down --volumes --remove-orphans' EXIT
smoke_compose build
smoke_compose up -d --wait database
smoke_compose run --rm --no-deps -w /srv/packages/db api node_modules/.bin/prisma migrate deploy --config prisma7.config.ts
smoke_compose up -d --wait --wait-timeout 120 agent api
origin="http://$(smoke_compose port api 3002)"
curl -fsS "$origin/health/ready"
node smoke.mjs "$origin"
