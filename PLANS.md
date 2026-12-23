# Siren development plan

## M1 — Development memory and offline baseline

**Verified on 22 December 2026.** The repository instructions live in [AGENTS.md](AGENTS.md). This file records progress and the criteria for future goals.

| Check | Evidence | Result |
| --- | --- | --- |
| Agent baseline | [Synthetic cases](apps/agent/evals/test_baseline.py) covering parsing, missing skills, scoped edits, dropped sections, retry limits and PDF text | 6/6 passed |
| Authentication | [HTTP integration tests](apps/api/auth.test.ts) against isolated PostgreSQL, including concurrent refresh and revocation | 5/5 passed |
| TypeScript | API, database, web, docs and shared UI | All five passed |

The agent checks use one synthetic resume and no model calls. They establish repeatable behavior for individual components. Generated prose, visual layout, provider reliability and browser flows remain unverified.

### Reproduce the checks

Use Node 24+, pnpm, Python 3.12+ and uv. Run from the repository root with PostgreSQL and the agent's PDF rendering dependencies available.

```bash
pnpm install
(cd apps/agent && uv run --locked python -m unittest discover -s evals -v)
for project in apps/api packages/db apps/web apps/docs packages/ui; do
  pnpm exec tsc -p "$project" --noEmit || exit 1
done
```

Set TEST_DATABASE_URL to a disposable PostgreSQL database. Apply the schema only to that test database. When it already has the current schema, run only the test command.

```bash
DATABASE_URL="${TEST_DATABASE_URL:?Set a disposable test database URL}" pnpm --filter @repo/db exec prisma db push --config prisma7.config.ts
pnpm --filter @repo/api test
```

## Current integration boundary

Express handles authentication using shared Zod validators and Prisma. The Python service runs the LangGraph workflow and holds drafts in memory for one hour after completion. Express now persists the latest completed draft, PDF and report per owner. Editing still depends on the short-lived agent job. Long-term preference memory and a full version archive remain separate milestones.

## Proposed follow-up goals

### M2 — Authenticated resume generation

- Connect the web sign-in flow to Express. Derive ownership from the verified session. Validate input before calling the Python agent.
- Persist resume versions and artifact references through Prisma. Preserve the last successful version when generation fails. Prevent duplicate versions on retries.
- Verify that two users cannot read, revise or download each other's drafts. Test unauthorized access, timeout, retry and logout. Run a browser flow from signup through PDF download against a deterministic agent fixture.
- Finish when these cases and M1 pass. Document the API contract and any database migration.

### M3 — Output quality and revision loop

- Expand the dataset to at least 20 synthetic cases covering different experience levels, missing skills, conflicting requirements and revision requests. Reserve a holdout set before prompt tuning.
- Compare generated claims with source facts. Require zero invented qualifications and no lost required facts in the reviewed set. Record failed case IDs and counts. Treat unsupported claims as failures even when relevance rises.
- Test invalid model responses, timeout and retry exhaustion with fixtures. Preserve the previous verified draft on failure.
- With an approved provider budget, run a separate live evaluation. Record model, prompt version, latency, cost and human review results. Report unavailable measurements as pending.

### M4 — User-controlled memory and release checks

- Store only confirmed preferences and facts with provenance. Support correction, deletion and opt-out. Verify isolation across users and persistence across restarts.
- Run offline checks in CI with an isolated test database. Verify production builds, browser flows and PDF layout before proposing release. Keep deployment separate.

## Paid access and comparisons — requested scope

- Create a script which compares the previous resume data with data generated after the agent finishes making changes and make them appear with a show changes button, They should appear on top of the line changed or as ghost text which is sort of faded or highlighted.
- Since we now have singup/login, I am creating a system where only paid users can see the resume output, if not there is a masking which cannot be broken. What we can do is not actually send a real resume, just show them a template with their name on it and rest of it is hidden with a blur and locked that tells them to pay.
- Create different tiers of users, add in db accordingly so we maintain data, Tier 1 : lowest paid :can create upto 3 resumes, Tier 2: can create upto 10, tier 3: can create upto 50.
- Do a cost calculation based on deepseek API cost or other data available, create a file, business document and add it to desktop, Write the cost for creating one resume without JD, one resume with JD matching, and one resume with JD alone without resume. Also add hosting cost and compute costs estimated and what metrics are used to calculate running cost including hosting.
- Add oAuth login for easier login and signup
- Add email push notifications with a template telling users to comeback and finish, if they generated a resume tell them their resume is waiting at just x INR,
- In business document write a report on whether We should build our own admin dashboard or integrate a 3rd party service. The metric is what is lower cost.
- Also can we setup sending whatsapp text messages, don't implement ,write in business document, What is needed to set it up along with cost. keep adding a monthly estimated running cost, with 1000 visitors and 10 paid conversions at the lowest cost.

### Verification on 22 December 2026

- All 11 Python checks passed. The new cases cover comparison anchors, unchanged rows, trailing deletions and denied direct access to private agent endpoints.
- All 7 API tests passed against an upgraded temporary PostgreSQL database. Checks include quota races at 3, 10 and 50, locked content, cross-account denial, download persistence, OAuth state and one-time redemption, reminders and unsubscribe.
- A headless Chrome smoke test drove the Express builder through signup, a locked preview, simulated operator upgrade, change toggling, revision and download. It used a synthetic agent response. Google and Resend used local test doubles. No live email or paid inference was requested.
- The three-page Siren-business-case.pdf was rendered, visually inspected and copied to the requested Desktop. WhatsApp was assessed only.
- [Launch configuration](apps/api/README.md) covers the database upgrade, private service key, Google and Resend settings, payment verification and plan assignment. One locked preview counts toward cumulative tier caps. The starter offer defaults to ₹14.99 for three resumes.
- Before launch, configure providers and verify them with authorized accounts. Payment verification is manual. Check layout and performance with production-like volumes and establish a data retention policy.
- Add a icon in the header with a drop down which shows user email-ID,
- In changes section , Right now changes are shown section wise. Make it so each before and after appear directly after each other. And in changes add a sub trigger which allows user to see changes across different sections. Remove original->draft and replace with section names for which changes have occurred. Each section will have changes appear in this order: First,the before then second the changed line right below.

### Header and change review · 22 December 2026

- Verified the signed-in email dropdown, outside-click dismissal and Escape in Chrome.
- Verified paired Before and After rows, standalone additions and removals, section filtering and restoring all sections with synthetic data on desktop and a 375 px mobile viewport.

### Folio landing page redesign

- Replaced the landing illustration with an original resume photograph, added expandable feature explanations and linked the builder, questionnaire and account controls from the new layout.
- Chrome checks passed at widths of 320, 390, 768 and 1440 pixels. Verified menu links, feature expansion, questionnaire and builder dialogs. With simulated auth responses, password sign-in retained the pasted text and the profile and sign-out controls worked.
- A live Google redirect and paid generation were outside this visual check. Check those with configured providers before release.

### Starter pricing

Verified ₹14.99 in the locked preview response and reminder template. All seven API tests passed. External checkout pricing must be configured separately.

### React frontend separation

- Moved the landing page, auth, builder and workspace to apps/web using React, TypeScript, Tailwind CSS and GSAP ScrollTrigger. Next.js serves port 3001 and forwards API requests to Express on 3002. Removed browser assets and page routes from the agent. Added regression checks for the removed endpoints.
- Web lint, production build, web and API type checks, 7 API tests and 11 agent tests passed. Chrome passed at 320, 390, 768 and 1440 pixels after fixing questionnaire focus. Verified scroll effects and reduced motion.
- Chrome with a temporary PostgreSQL database, real Express API and simulated generation passed signup, locked preview, paid access, revision, download, sign-in and reopening a draft. Confirmed the running development website and auth proxy respond. Next release check requires a configured Google account and authorization for live model use.

### Read-only admin dashboard · 23 December 2026

- Added /admin for active ADMIN sessions. The web menu uses the current profile and Express checks the live role on every metrics request. The dashboard refreshes every minute.
- Paid accounts use assigned tiers 1–3. Claims track the first authorized GET for an available PDF. Existing drafts start with unknown claim history. Copies created before copy tracking may inflate historical usage.
- Verified all four migrations on disposable PostgreSQL, API tests including access, plan counts and repeated PDF downloads, web and API type checks, web lint and production build. Chromium verified signed-out and non-admin denial, admin refresh, 30-day rows and page widths at 320, 390, 768 and 1440 pixels.
- Next release step is to apply 0003_pdf_claim and 0004_resume_copy and regenerate Prisma Client before starting the updated API. Use an existing ADMIN account. Deployment and live payment verification were skipped. Receipt-based reporting depends on the payment ledger.
