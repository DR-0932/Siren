# Authentication API

Use Node 24 or newer and run `pnpm install` at the repository root.
Prisma Client is generated during installation. After editing the schema, run
`pnpm --filter @repo/db generate` to refresh the client.
Set `DATABASE_URL` to a PostgreSQL database with the schema in
`packages/db/prisma/schema.prisma`. For a new empty development database,
export that variable and run `pnpm --filter @repo/db exec prisma db push --config prisma7.config.ts`.
Set `JWT_SECRET` to a random secret generated with `openssl rand -hex 32`.
Run `pnpm --filter @repo/api start`. The server reads environment variables
or `apps/api/.env` and defaults to port 3002. Use HTTPS in production.

All POST requests take JSON under `/api/auth`.

| Method | Path | Input | Success |
| --- | --- | --- | --- |
| POST | /signup | email, password (8–256 characters), optional name | 201 with token and refreshToken |
| POST | /signin | email, password | 200 with token and refreshToken |
| POST | /refresh | refreshToken | 200 with a new token and refreshToken |
| POST | /logout | refreshToken | 200, revokes that session |
| GET | /me | Authorization header with Bearer followed by the token | 200 with user (id, email, name, role) |

Replace both tokens after refresh. Access tokens last 15 minutes. Sessions
expire 30 days after signup or signin. Logout invalidates all access tokens
for that session immediately. Signup and signin share a per-process limit of
30 requests per IP per 15 minutes.

Run `pnpm --filter @repo/api check-types` and `pnpm --filter @repo/api test`.
Tests require `TEST_DATABASE_URL` pointing to a separate PostgreSQL database
with the same schema. They create and remove a randomly named account.

## Paid resume workspace

Run `bash scripts/start-local.sh` from the root for local development. The [Next.js frontend](../web/README.md) on port 3001 forwards requests to Express on port 3002. Expose the web server over HTTPS and keep both backend services private. Generate separate random values for JWT_SECRET and AGENT_SERVICE_KEY. Export the latter in both the API and Python server environments. Start the agent with `pnpm agent` and the API with `pnpm --filter @repo/api start`. AGENT_URL defaults to http://127.0.0.1:8000. Direct agent endpoints reject requests without the private key.

For an existing database matching the previous schema, back up first and apply [the additive upgrade](../../packages/db/prisma/upgrades/paid-access.sql) once with `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f packages/db/prisma/upgrades/paid-access.sql` from the root. For a fresh database use the schema push above instead. Regenerate the client afterward.

### Plans and payments

Every new account starts FREE with one locked generation. TIER_1, TIER_2 and TIER_3 allow 3, 10 and 50 total successful or pending resumes respectively. The locked draft consumes one slot after upgrade. Failed creations release their slot. Revisions do not consume slots. Limits are cumulative, with no monthly reset. Changing tiers preserves existing drafts.

STARTER_INR defaults to 14.99. Set CHECKOUT_URL to an HTTPS payment page and match its price to STARTER_INR. The operator must verify payment and account ownership independently before running this command from apps/api with database access.

```sh
node --env-file-if-exists=.env set-tier.ts customer@example.org TIER_1
```

Use FREE for revocation. No browser endpoint can grant a plan. There is no automatic payment capture or webhook. Reload the workspace after promotion. A downgrade blocks future access but cannot erase previously downloaded files.

### Providers and reminders

Set PUBLIC_ORIGIN to the public HTTPS origin without a path. Register a Google web OAuth client with the exact redirect URI `<origin>/api/auth/google/callback` and set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Password and Google identities are not linked automatically. Google credentials stay on the server.

Set RESEND_API_KEY and REMINDER_FROM for a verified sender. A separate opt-in schedules one reminder after an hour. A completed free draft gets the configured INR offer. Paid users see a ready message and unfinished accounts receive a return prompt. The minute worker requires a running API. Keep the sender disabled until consent, sender verification and delivery have been tested. Test fixtures intercept external requests. Never point TEST_DATABASE_URL at live data.

### Operations

The agent caches edits for one hour. For new drafts the API restores expired sessions from a private PostgreSQL checkpoint. See the [deployment guide](../../deploy/README.md). The API saves the latest completed preview, PDF and report in PostgreSQL. The saved resume selector restores access after login. Protect database backups, restrict operator access and set a retention policy before production. Run one worker instance for this pilot. Account creation limits alone do not prevent users from registering multiple accounts. Set a provider spending limit and monitor queue load before opening free generation to the public.

### Local demo accounts

Apply `packages/db/prisma/upgrades/tester.sql` once after the paid-access upgrade on existing databases. Generate Prisma Client again and restart the API. Fresh schema pushes already include TESTER.

Create a dedicated account through normal signup. From apps/api, point DATABASE_URL at the test database and run `node --env-file-if-exists=.env set-tier.ts demo@example.test TESTER`. Only trusted operators can assign this tier. TESTER removes the resume count limit and unlocks the account's own documents. Provider charges, queue limits and account isolation still apply. Use FREE to revoke access. Keep passwords out of source control.

## Deployment health checks

Point the process liveness probe at `GET /health/live` on Express. A running process returns 204 even when a dependency is unavailable. Use `GET /health/ready` to decide whether to route traffic. It returns 204 when Prisma can read the resume table and the private agent accepts the gateway key with both queue tasks running. A dependency failure returns 503. Keep probes on the internal service network. The checks do not call the paid model or confirm provider credentials. Verify those separately before launch.

## Resume library

Authenticated requests use the current X-Draft-Key. GET /jobs/versions returns previous version IDs, numbers and timestamps. POST /jobs/restore accepts versionId and currentVersion. It saves the current export and restores the selected snapshot as a new version. A stale version returns 409. PATCH /jobs/title accepts a title up to 100 characters.

POST /jobs/duplicate requires an Idempotency-Key UUID and uses one plan slot. DELETE /jobs/draft clears the saved files, input, preview and history. The quota record remains. The private worker cache expires independently after one hour.
