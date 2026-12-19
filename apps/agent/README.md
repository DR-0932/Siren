# Resume agent

From the repository root, run `pnpm agent` with uv, Pango and Carlito installed.
Configure DEEPSEEK_API_KEY in apps/agent/.env. The legacy DEEPSEEK_API name is supported. DEEPSEEK_MODEL defaults to
deepseek-flash. Process environment settings take priority over .env.

Press Ctrl+C to stop the server.

Open http://127.0.0.1:8000/ and upload a PDF, DOCX or TXT file, or paste your
candidate details. A JD alone generates a tailored draft with placeholders through the same judge. The agent sends resume sections and the JD
to DeepSeek. Unsectioned resumes are sent in full. Keep this service private.

## Workflow

The LangGraph workflow in resume_agent/orchestration/workflow.py parses candidate
text, applies JD scoring when available, requests a DeepSeek review and renders
the original facts in the validated section order. Invalid plans get one retry.
A missing key, failed model call or failed skill verification stops generation.
The server logs provider status and request ID without printing candidate text.

## API

POST /ingest accepts a multipart file. POST /generate accepts resume, jd or both. Use /generate/pdf for the PDF, /generate/report
for scoring JSON or /generate/bundle for both. See /docs for schemas.

Curated skills live in resume_agent/scoring/synonyms.json. New spellings are
verified by DeepSeek and stored locally in data/vocabulary. Keep inputs and
generated files private.

## Browser workspace

The monochrome Folio interface lives in resume_agent/frontend. Open / to paste or
upload a JD or resume, or provide questionnaire answers. POST /jobs accepts both
file and text fields and returns a private draft key. The browser keeps this key in
sessionStorage and sends it as X-Draft-Key, never as a URL parameter. /workspace
polls the queue and displays a reflowed version of the PDF content. Downloads
and the agent activity panel refer to the same completed version.

Run a single Uvicorn worker. The local FIFO and drafts are held in process memory.
Restarting the service clears them. Finished jobs expire after an hour, so download
your work before leaving. Revisions run through DeepSeek and the shared judge.
Check rewritten claims against the original before using the PDF.

Optional follow-up preferences are stored in data/contacts/subscriptions.db
(SQLite). Only the explicitly entered email address or WhatsApp number, channel,
topic and opt-in time are stored there. No messages are sent. LinkedIn currently
links to the public homepage. Keep the service local until you add authentication,
rate limits and durable job storage.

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
