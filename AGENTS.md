<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": true` in the root `turbo.json` or `turbo.jsonc` to opt in; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

# Siren development guide

Read [PLANS.md](PLANS.md) for milestone scope, acceptance criteria and verification commands. Work on the requested milestone only. Check the working tree before editing and preserve unrelated work.

## Architecture and conventions

- Use pnpm from the repository root. Use uv and the locked Python environment in `apps/agent`.
- Run all Git staging, commit and GitHub push commands from the `my-app/` repository root. Verify the root with `git rev-parse --show-toplevel` before staging changes.
- Keep Express route registration in `apps/api/routes` and named handlers in `apps/api/controllers`. Type Express parameters explicitly. Keep synchronous helpers synchronous.
- Put Zod schemas and parsing in `packages/validation`. Import the validators through `@repo/validation`.
- Use Prisma Client through `@repo/db`. Pass the client into the application so tests can use an isolated database. Regenerate the client after schema changes. Never edit generated files.
- Group files by feature and responsibility. Separate UI, request handlers, business logic, storage and test fixtures. Keep entry points focused on wiring. Split unrelated responsibilities before extending a large file.
- Add a short purpose comment above each named function. Use descriptive names, separate logical steps with blank lines and keep changes easy to review.
- Keep LangGraph retries bounded. Preserve candidate facts and distinguish job requirements from verified experience. Use synthetic examples in tests. Never log secrets or personal resume data.

## Working toward a goal

1. Identify the relevant acceptance checks in PLANS.md. Inspect existing behavior before making changes.
2. Implement a small change, run the relevant checks and review the diff. Fix failures without weakening assertions. Add a regression case for each confirmed defect.
3. Record verified outcomes, unresolved failures and the next step in PLANS.md. Keep durable conventions here. Do not record credentials, production data or chat transcripts.
4. Continue until the requested checks pass or further work requires user input. Distinguish skipped checks from passing ones. Get explicit authorization before paid model runs, deployment or pushing changes.
