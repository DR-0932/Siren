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

Express handles authentication using shared Zod validators and Prisma. The Python service runs the LangGraph workflow and holds drafts in memory for one hour after completion. Express now persists the latest completed draft, PDF and report per owner. New completed drafts can restore editing state from PostgreSQL after worker expiry. Superseded versions are archived when a revision succeeds. Long-term preference memory is pending.

## Proposed follow-up goals

### M2 — Authenticated resume generation

- Connect the web sign-in flow to Express. Derive ownership from the verified session. Validate input before calling the Python agent.
- Persist resume versions and artifact references through Prisma. Preserve the last successful version when generation fails. Prevent duplicate versions on retries.
- Verify that two users cannot read, revise or download each other's drafts. Test unauthorized access, timeout, retry and logout. Run a browser flow from signup through PDF download against a deterministic agent fixture.
- Finish when these cases and M1 pass. Document the API contract and any database migration.

### M3 — Output quality and revision loop

- Expand the dataset to at least 50 synthetic cases covering different experience levels, missing skills, conflicting requirements and revision requests. Reserve a holdout set before prompt tuning.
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

### Vercel frontend preview

Deployed a standalone copy of apps/web to https://siren-folio-web.vercel.app via CLI. Chrome verified the landing page, image, builder, preview notice and workspace route. Web lint and TypeScript passed. The deployment has no Git integration. Connect a hosted Express API through API_ORIGIN and redeploy after configuring PostgreSQL and the private agent. Verify sign-in, saving and generation before opening account access.

### Account dialog redesign

Verified both account modes in Chrome at 320, 390 and 1280 pixels. Checked password visibility, keyboard submission, invalid credentials and switching modes without losing the email. Production build, web lint, TypeScript, seven API tests and the isolated signup-to-saved-draft browser flow passed. Generation used a fixture. Google layout used a simulated provider flag. The new dialogs are local pending deployment.

## Production roadmap

Work through these milestones in order. Defer all remaining AI evaluations to milestone 7, immediately before deployment. Keep ordinary integration tests in each milestone. Estimates assume access to the necessary services. Check off a task only after verification. M2–M4 above give additional engineering acceptance criteria.

### 1. Local foundation

- [x] Verify isolated database migrations, authentication, private worker readiness and draft recovery. Keep hosted provisioning for the final milestone.

### 2. Workspace (3–5 days)

- [x] Save previous versions, restore without losing the latest version, rename, duplicate and delete. Verify owner isolation, conflicts and worker recovery for new drafts.
- [ ] Add direct editing, autosave, undo and redo.
- [ ] Add three ATS-friendly templates, PDF and DOCX exports, progress feedback and a reusable candidate profile with correction, deletion and opt-out. Check exported text order and page breaks.

### 3. Payments and costs (2–3 days)

- [ ] Evaluate Razorpay for UPI and cards. Verify payments server-side, handle duplicate and delayed events, recover failed purchases, grant credits once and show receipts, payment history and remaining credits.
- [ ] Test ₹14.99 for three resumes, including the locked draft. Gross revenue is about ₹5 per resume. Target total cost at or below ₹2 and contribution around ₹3. Measure model calls, revisions, hosting, payment fees and free generations. Compare actual costs with and without cloud credits.

### 4. Security and reliability (2–3 days)

- [ ] Verify emails, add password recovery, secure uploads, abuse controls, provider spend caps, rate limits and error monitoring. Exercise backup restoration and incident recovery.
- [ ] Support account and resume deletion, define retention, and review privacy, service and refund terms before accepting payments. Keep personal data out of logs.

### 5. Operator dashboard (2–3 days)

- [ ] Require operator permissions and audit changes. Show registrations, active users, plans, conversion, revenue, refunds, AI tokens and cost, retries, quality feedback, failed jobs, queue depth and latency. Support reviewed upgrades and credit adjustments.

### 6. Private beta preparation (5–7 days)

- [ ] Prepare to invite 20–30 users after deployment and before public paid registration. Measure completion rate, download rate, revisions per draft, total cost per completed resume and willingness to pay ₹14.99. Review failures and resolve blockers before wider release.

### 7. Resume quality (3–5 days)

- [ ] Cover 50 synthetic resumes across roles, seniority, skill gaps and conflicting requirements. Reserve a holdout set. Test edits, malformed responses, timeouts and retry limits.
- [ ] Review source facts and job requirements separately. Identify relevant experience, generate, check claims and formatting, then allow one correction before export. Preserve the last good draft on failure.
- [ ] Require zero invented qualifications, incorrect dates or lost essential facts and 100% readable PDFs on the reviewed set. Check layout visually. Track failures by case ID.
- [ ] After budget approval, measure live completion above 98%, p95 latency below 30 seconds and cost for every attempt including retries. Record model and prompt version. Offline checks cannot establish these metrics.

### 8. Hosted customer journey (2–3 days)

See [the deployment guide](deploy/README.md) for required settings and owner actions.

- [ ] Run CI on pushes and pull requests. Require lint, types, production build, isolated PostgreSQL tests and infrastructure probes. Add a separate approved deployment workflow with rollback.
- [ ] Separate development, staging and production data and secrets. Provision managed PostgreSQL with backups and migrations. Run Express behind HTTPS and keep the Python agent private. Add service health checks.
- [ ] Set API_ORIGIN on Vercel, configure the domain and Google OAuth redirect, and deploy the latest UI. Verify password and Google signup, logout, draft ownership, generation, paid download and reopening a saved draft from a fresh browser.

### After beta

Prioritize job tracking, job URL import, skill gap guidance, interview preparation, cover letters and multiple job-specific resumes from one confirmed profile using beta feedback.

### Production work started — 22 December 2026

- [x] Added separate application and worker probes. Verified Express, PostgreSQL and FastAPI together using a disposable database. Live and ready returned 204. Stopping the worker changed readiness to 503. Tests also cover invalid service keys and a failed database connection.
- [x] Ran 50 synthetic resumes across 10 roles and five seniority levels through parsing, ranking and PDF extraction. All 50 preserved the selected facts and dates and excluded the tested missing requirement. Ten cases are reserved from prompt tuning. These checks use short synthetic documents and do not measure model writing or visual layout.
- [x] Tested malformed revision recovery, exhaustion after two invalid replies and provider timeout without modifying the prior draft. All 16 agent tests and 8 API tests passed locally. Web lint, web and API type checks, production build and whitespace checks passed.
- [ ] Run .github/workflows/checks.yml on GitHub. Both jobs parsed locally. A clean hosted runner and deployment workflow remain unverified. Next, configure staging, verify migrations and recovery, and exercise the hosted signup-to-download flow. Live inference, deployments and pushes require separate approval.

### Staging preparation and draft recovery

- [x] Built both production Docker images and ran the stack against disposable PostgreSQL. Verified readiness, signup, logout, password sign-in and profile retrieval. Applied the initial migration twice on a separate fresh database and confirmed no schema drift.
- [x] Verified recovery of new draft checkpoints after expiry or worker loss, overlapping edit rejection, owner checks and rejection of browser-supplied checkpoints. Eight API tests, three worker integration tests and API type checking passed. Existing drafts without checkpoints may require a new upload. In-flight work still needs a durable queue.
- [ ] Owner setup is listed in [deploy/README.md](deploy/README.md). Confirm the cloud project, region, spending limit and API hostname before provisioning. Next check the hosted stack, proxy and OAuth callback. AI evaluations are deferred to milestone 7 and excluded from regular CI.

### Workspace library and revision history

- Verified both migrations on disposable PostgreSQL. All eight API tests passed, including stale restore rejection, isolation, duplicate request retries, reminder behavior and deletion. Web lint, TypeScript checks and production build passed.
- Chrome with real authentication, isolated PostgreSQL and a simulated generator verified editing, reopening, renaming, restoring version 1 as version 3, copying and deleting on a 360-pixel viewport. Confirmed completed jobs with a stage field stop polling.
- Copies use a plan slot. Deletion erases saved content, downloads and versions while keeping a usage record. Temporary worker data may remain until expiry. No historical versions were reconstructed. Next work is direct editing with autosave and undo. Deployment and AI evaluations remain deferred.

### Preserve project hyperlinks

- Read external PDF annotations and Word hyperlinks, including Word table cells and field codes. Persist the destination separately from the model-visible label in the draft checkpoint. Render the same links in React and the exported PDF. Show unresolved destinations under Links.
- Eleven targeted tests passed, including separate URLs for repeated labels after project reordering, unsafe action filtering and missing Poppler. Web lint, type checks, production build and local readiness passed.
- Chrome uploaded synthetic PDF and DOCX resumes through Express and the Python queue against disposable PostgreSQL. Verified both preview anchors and actual downloaded PDF annotations, including query parameters. Only the model response was simulated. Drafts that already lost their URLs need the original upload to recover them.

### Read-only admin dashboard · 23 December 2026

- Added /admin for active ADMIN sessions. The web menu uses the current profile and Express checks the live role on every metrics request. The dashboard refreshes every minute.
- Paid accounts use assigned tiers 1–3. Claims track the first authorized GET for an available PDF. Existing drafts start with unknown claim history. Copies created before copy tracking may inflate historical usage.
- Verified all four migrations on disposable PostgreSQL, eight API tests including access, plan counts, duplicate exclusion and repeated PDF downloads, web and API type checks, web lint and production build. Chromium verified signed-out and non-admin denial, admin refresh, 30-day rows and page widths at 320, 390, 768 and 1440 pixels.
- Next release step is to apply 0003_pdf_claim and 0004_resume_copy and regenerate Prisma Client before starting the updated API. Use an existing ADMIN account. Deployment and live payment verification were skipped. Receipt-based reporting depends on the payment ledger.

### Skill learning resources · 24 December 2026

- Python groups original resume and JD skills using the existing vocabulary without additional model calls. Draft alignment remains separate. Express preserves the optional review data through its existing saved content field.
- The review panel prioritizes missing skills, followed by matched skills and refreshers. JD-only drafts show job topics. Older reports and unsupported skills omit the panel when no links apply. The local catalog covers React, Docker, Python and AWS.
- Zustand manages the default expansion setting. A 30-day SameSite=Lax cookie scoped to /workspace stores only a boolean and uses Secure on HTTPS. Existing authentication is unchanged.
- All 24 agent tests and 8 API tests passed, including source versus draft evidence and saved topic retrieval on disposable PostgreSQL. API type checking, web lint and production build passed. Chromium with synthetic API responses verified keyboard expansion, 16 links, preference reload, JD-only and legacy reports, and panel widths at 320, 390, 768 and 1440 pixels.
- Next step is to extend the catalog as supported skills grow and periodically check external destinations. No paid model calls or deployment.

### Workspace review styling · 24 December 2026

- Removed the full-width dock gradient and kept the floating edit form interactive. Role fit now groups the verdict, alignment bar, skill counts, experience and individual gaps in one card.
- Web lint and type checks passed. Chromium verified the transparent dock and review flow with synthetic data. Inspected the rendered role fit card. Next check is user feedback on the local workspace.
