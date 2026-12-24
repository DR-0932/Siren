# Deploy Folio

The web app runs on Vercel. The Compose stack runs Express and one private Python worker on a Docker host. It expects an external PostgreSQL database. Use a different host or isolated project, database, keys and frontend origin for each environment.

## What the owner supplies

1. Confirm the hosting project, region, spending limit and domain. For the Google Cloud option, use a VM with Docker Compose and a managed PostgreSQL database reachable from that VM. Enable backups and verify restoration before using real resumes. Keep PostgreSQL and the worker off the public internet.
2. Set up an HTTPS API address. Route it to the host's loopback port 3002 with a reverse proxy. Forward only the application paths under /api/auth, /jobs and /reminders. Keep /health internal. Limit uploads to 25 MB. The Express service accepts 24 MB multipart bodies.
3. On the backend host run `bash deploy/init-env.sh` once. It creates the ignored file `deploy/.env` with two random keys. Supply DATABASE_URL for the hosted database and DEEPSEEK_API_KEY for generation. Confirm PUBLIC_ORIGIN matches the browser address. Use a separate provider key and spending limit per environment. Do not paste secrets into chat or commit the file.
4. In the Vercel project, set API_ORIGIN to the HTTPS backend origin without a path. Redeploy the frontend after setting it. Use the apps/web root with access to the monorepo workspace dependencies. The existing standalone preview has no automatic Git deployment.
5. Optional Google login requires a Web OAuth client. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the backend. For the current Vercel host register `https://siren-folio-web.vercel.app/api/auth/google/callback`. Update both the redirect and PUBLIC_ORIGIN for a new domain. Password auth is independent.
6. Optional reminder emails require RESEND_API_KEY and a verified REMINDER_FROM. Keep reminders disabled until the sender is verified. Payment automation is pending.

## Local container check

Run `bash deploy/smoke.sh` from the repository root with Docker Compose, Node, curl and OpenSSL. It creates its own project, credentials and disposable PostgreSQL volume, runs the migration and tests the private worker, API, registration, logout and sign-in. It makes no paid model calls.

## Start a fresh environment

Run from the repository root. Use a clean shell so exported development variables cannot override the server file. A host secret manager can inject the same values instead.

```sh
docker compose --env-file deploy/.env -f deploy/compose.yaml config --quiet
docker compose --env-file deploy/.env -f deploy/compose.yaml build
docker compose --env-file deploy/.env -f deploy/compose.yaml run --rm --no-deps -w /srv/packages/db api node_modules/.bin/prisma migrate deploy --config prisma7.config.ts
docker compose --env-file deploy/.env -f deploy/compose.yaml up -d --wait
curl -fsS http://127.0.0.1:3002/health/ready
```

The baseline migration targets an empty database. For a pre-existing schema, take a verified backup, compare it with prisma/schema.prisma and resolve the baseline as applied only after confirming an exact match. Never run the legacy upgrade SQL on top of the initial migration.

Verify password sign-in, isolation between two users and saved downloads in staging. A green readiness probe checks the database and worker. It does not validate the model key. Before each release retain the previous images and backup. On failure restore the previous compatible images and recheck readiness. A schema rollback needs a reviewed restore plan.

## Draft storage

New successful drafts store original parsed inputs, sections and the last document in PostgreSQL so an authorized edit can resume after worker loss. Raw uploads are not needed for recovery. Include these sensitive records in retention, deletion and backup controls. Existing drafts without a checkpoint still allow downloads. Their owners may need to re-upload to edit. In-flight jobs do not survive a worker restart.
