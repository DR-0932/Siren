#!/usr/bin/env bash
# Create a private file once per environment. Never overwrite an existing key.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
set -C
jwt=$(openssl rand -hex 32)
gateway=$(openssl rand -hex 32)
cat >.env <<ENV
# Required on the backend host. Use unique values per environment.
JWT_SECRET=$jwt
AGENT_SERVICE_KEY=$gateway
DATABASE_URL=
DEEPSEEK_API_KEY=
PUBLIC_ORIGIN=https://siren-folio-web.vercel.app

# Optional Google sign-in and reminder delivery.
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
RESEND_API_KEY=
REMINDER_FROM=
ENV
echo "Created deploy/.env. Fill the empty required settings before starting services."
