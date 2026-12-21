# Authentication API

Use Node 24 or newer and run `pnpm install` at the repository root.
Set `DATABASE_URL` to a PostgreSQL database with the schema in
`packages/db/prisma/schema.prisma`. For a new empty development database,
export that variable and run `pnpm --filter @repo/db exec prisma db push --config prisma7.config.ts`.
Set `JWT_SECRET` to a random secret generated with `openssl rand -hex 32`.
Run `pnpm --filter @repo/api start`. The server reads environment variables
or `apps/api/.env` and defaults to port 3001. Use HTTPS in production.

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
