FROM node:26-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/* && npm install --global pnpm@11.25.0
WORKDIR /srv
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/db/package.json packages/db/prisma7.config.ts packages/db/
COPY packages/db/prisma packages/db/prisma
COPY packages/validation/package.json packages/validation/
RUN pnpm --filter @repo/api... install --frozen-lockfile && pnpm --filter @repo/db generate
COPY apps/api/*.ts apps/api/
COPY apps/api/services apps/api/services
COPY apps/api/controllers apps/api/controllers
COPY apps/api/routes apps/api/routes
COPY apps/api/clients apps/api/clients
COPY packages/db/index.ts packages/db/
COPY packages/validation/*.ts packages/validation/
ENV NODE_ENV=production PORT=3002
USER node
CMD ["node", "apps/api/index.ts"]
