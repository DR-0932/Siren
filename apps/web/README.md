# Folio web

Run `bash scripts/start-local.sh` from the repository root and open http://localhost:3001. The script starts the local PostgreSQL database, private Python agent, Express API and Next.js development server. Configure the model key in `apps/agent/.env` for real generation.

For frontend work with the services already running, use `pnpm --filter web dev`. Next.js forwards `/api`, `/jobs` and `/reminders` to Express on http://127.0.0.1:3002. Set API_ORIGIN before building if Express runs elsewhere. Only the API needs the agent service key.

## Code

- `app/components/landing.tsx` contains the landing page and GSAP ScrollTrigger effects. Reduced motion disables them.
- `app/components/folio.tsx` handles navigation, authentication and the saved resume library.
- `app/components/builder.tsx` handles uploads, pasted text and the questionnaire.
- `app/components/workspace.tsx` and `review.tsx` handle the preview, edits and downloads.
- `app/globals.css` loads Tailwind CSS and the Folio styles. The resume photo lives in `public/assets`.

Run `pnpm --filter web lint`, `pnpm --filter web check-types` and `pnpm --filter web build` from the repository root.
