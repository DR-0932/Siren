# Resume agent

From the repository root, run `pnpm agent` with uv, Pango and Carlito installed.
Configure DEEPSEEK_API_KEY in apps/agent/.env. The legacy DEEPSEEK_API name is supported. DEEPSEEK_MODEL defaults to
deepseek-flash. Process environment settings take priority over .env.

Press Ctrl+C to stop the server.

Share a random AGENT_SERVICE_KEY of at least 32 characters with the [Express gateway](../api/README.md). Keep this service private. All browser pages and assets live in [apps/web](../web/README.md). The agent sends resume sections and the job description to DeepSeek. Unsectioned resumes are sent in full.

## Workflow

The LangGraph workflow in resume_agent/orchestration/workflow.py parses candidate
text, applies JD scoring when available, requests a DeepSeek review and renders
the original facts in the validated section order. Invalid plans get one retry.
A missing key, failed model call or failed skill verification stops generation.
The server logs provider status and request ID without printing candidate text.

## API

All direct requests require the server-only X-Agent-Service-Key header. Never provide the key to browsers. Bind the agent to loopback or a private network.

POST /ingest accepts a multipart file. POST /generate accepts resume, jd or both. Use /generate/pdf for the PDF, /generate/report
for scoring JSON or /generate/bundle for both. Use authenticated GET /openapi.json for schemas.

Curated skills live in resume_agent/scoring/synonyms.json. New spellings are
verified by DeepSeek and stored locally in data/vocabulary. Keep inputs and
generated files private.

## Draft jobs

POST /jobs accepts multipart inputs and returns a private token for the gateway. The gateway uses X-Draft-Key to poll /jobs/current, request revisions and download results.

Run one Uvicorn worker. Restarting clears the in-memory queue and editing sessions. The gateway stores completed drafts, private editing checkpoints and downloads in PostgreSQL. It calls the private /jobs/restore route when a saved editing session expires.

## Reviewing a draft

The workspace uses Review, Scores and Changes panels. Scores are model judgments
of writing quality out of 100. The fit verdict compares the role's requirements
with the resume. The separate alignment percentage counts recognized skills
(including optional skills) and explicit years, not interview probability.
A single input does not receive a candidate fit verdict.

Changes are computed from parsed source lines and section order. After a revision,
the baseline is the last successful version. Styling and whitespace normalization
are excluded. The JSON report includes the same review and before/after entries.

Install Poppler (pdftotext) for better word separation on PDFs with positioned
glyphs. Encrypted PDFs and hosts without Poppler use pypdf.
