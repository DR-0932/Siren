import json
import logging
import asyncio
import re
from contextlib import asynccontextmanager
from fastapi import Header, Request as WebRequest
from fastapi.staticfiles import StaticFiles
from resume_agent.jobs import JobQueue, subscribe
from zipfile import ZipFile
from io import BytesIO

from resume_agent.paths import ROOT
from fastapi import FastAPI, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse, Response, StreamingResponse
from fastapi.concurrency import run_in_threadpool
from resume_agent.rendering.resume_pdf import render_pdf
from pydantic import BaseModel, Field, ValidationError
from resume_agent.parsing.pdf_parser import load_pdf
from resume_agent.parsing.spacing import measure_spacing

from resume_agent.parsing.docx_parser import parse_docx
from resume_agent.deepseek import DeepSeekError, receipts
from resume_agent.orchestration.workflow import Request, agent

# Start and stop queue workers with the FastAPI application.
@asynccontextmanager
async def lifespan(app):
    queue = app.state.queue = JobQueue()
    workers = [asyncio.create_task(queue.work(run_agent)), asyncio.create_task(queue.expire())]
    try:
        yield
    finally:
        for task in workers:
            task.cancel()
        await asyncio.gather(*workers, return_exceptions=True)


app = FastAPI(lifespan=lifespan)
app.mount("/assets", StaticFiles(directory=ROOT / "resume_agent/frontend"), name="assets")


# Run the resume workflow and return the reviewed draft.
@app.post("/generate")
async def generate(body: Request):
    draft, _, _ = await run_agent(body)
    return draft


# Expose live node completion to the queue without changing the direct API.
async def run_agent(body, job=None, instruction=""):
    inputs = {"request": body}
    if instruction:
        inputs.update(prior=job.sections, instruction=instruction)
    sections, change = [], ""
    calls = []
    steps = []
    token = receipts.set(calls)
    result = None
    try:
        async for update in agent.astream(inputs, stream_mode="updates"):
            for node, values in update.items():
                steps.append(node)
                logging.getLogger("uvicorn.error").info("LangGraph completed %s", node)
                if job:
                    job.stage = {"parse": "Matching your experience", "draft_from_jd": "Reviewing the draft",
                                 "evaluate": "Reviewing your resume", "propose": "Checking the section order",
                                 "render": "Checking skills and matches", "revise": "Reviewing your changes"}.get(node, job.stage)
                if node == "render":
                    sections = values["prior"]
                if node == "revise":
                    change = values["change"]
                if node == "analyze":
                    result = values["result"]
        if not result or not any(call["purpose"] == "resume review" for call in calls):
            raise DeepSeekError("No DeepSeek review was recorded. No PDF generated.")
        result["report"]["execution"] = {"steps": steps, "deepseek": calls}
        return result, sections, change
    except DeepSeekError as error:
        raise HTTPException(error.status, str(error)) from error
    finally:
        receipts.reset(token)


# Validate the upload and dispatch it to the matching text parser.
@app.post("/ingest")
def ingest(file: UploadFile, password: str | None = Form(None)):
    if (file.content_type or "").startswith("image/"):
        raise HTTPException(415, "Image uploads are unsupported")
    data = file.file.read(20 * 1024 * 1024 + 1)
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(413, "Upload exceeds 20 MiB")
    ext = (file.filename or "").lower().split(".")[-1]
    if ext not in {"pdf", "docx", "txt"}:
        raise HTTPException(415, "Expected PDF, DOCX or TXT")
    try:
        if ext == "pdf":
            return load_pdf(data, password)
        elif ext == "docx":
            return parse_docx(data, file.filename or "")
        else:
            text = data.decode("utf-8-sig")
    except Exception as exc:
        raise HTTPException(422, "Unable to read document") from exc
    if not text.strip():
        raise HTTPException(422, "No text found")
    return {"text": text, "spacing": [measure_spacing(text)]}


class Chat(BaseModel):
    message: str = Field(min_length=1, max_length=50000, pattern=r"\S")
    jd: str = Field(default="", max_length=20000)


# Stream an existing resume through the draft workflow.
@app.post("/chat")
async def chat(body: Chat):
    result = await generate(Request(resume=body.message, jd=body.jd))

    # Send draft lines followed by the completion event.
    async def events():
        for line in result["text"].splitlines(keepends=True):
            yield "data: " + json.dumps({"type": "token", "text": line}) + "\n\n"
        yield 'data: {"type":"done"}\n\n'

    return StreamingResponse(events(), media_type="text/event-stream")


# Generate a PDF from the same validated source and ranking used for text drafts.
@app.post("/generate/pdf")
async def generate_pdf(body: Request):
    draft = await generate(body)
    try:
        data, pages = await run_in_threadpool(render_pdf, draft["document"])
    except ValueError as error:
        raise HTTPException(422, "Could not create a readable resume") from error
    return Response(data, media_type="application/pdf", headers={
        "Content-Disposition": 'attachment; filename="resume.pdf"',
        "Cache-Control": "no-store",
        "X-Page-Count": str(pages),
        "X-Resume-Mode": "model",
        "X-Agent-Execution": json.dumps(draft["report"]["execution"]),
    })


# Download the exact report for this generation without shared output filenames.
@app.post("/generate/report")
async def generate_report(body: Request):
    draft = await generate(body)
    return Response(json.dumps(draft["report"], indent=2), media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="report.json"',
                             "Cache-Control": "no-store"})


# Produce both artifacts from one agent invocation so scores describe the same draft.
@app.post("/generate/bundle")
async def generate_bundle(body: Request):
    draft = await generate(body)
    data, pages = await run_in_threadpool(render_pdf, draft["document"])
    output = BytesIO()
    with ZipFile(output, "w") as bundle:
        bundle.writestr("resume.pdf", data)
        bundle.writestr("report.json", json.dumps({**draft["report"], "pages": pages}, indent=2))
    return Response(output.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": 'attachment; filename="resume.zip"',
                             "Cache-Control": "no-store"})


# Serve the resume form from the agent so no separate frontend server is required.
@app.get("/workspace", include_in_schema=False)
@app.get("/", include_in_schema=False)
def index():
    return FileResponse(ROOT / "resume_agent" / "frontend" / "index.html")


# Adapt the browser form to the same ingestion and PDF workflow as the JSON API.
@app.post("/run", include_in_schema=False)
async def run_form(jd: str = Form(""), resume: str = Form(""), file: UploadFile | None = None):
    try:
        if file and file.filename:
            if resume.strip():
                return PlainTextResponse("Either paste a resume or upload one, not both.", 400)
            parsed = await run_in_threadpool(ingest, file)
            resume = parsed["text"]
        if not (jd.strip() or resume.strip()):
            return PlainTextResponse("Provide a job description or resume.", 400)
        body = Request(jd=jd, resume=resume)
    except ValidationError:
        return PlainTextResponse("Limit the JD to 20,000 characters and the resume to 50,000.", 422)
    except HTTPException as error:
        return PlainTextResponse(error.detail, error.status_code)
    try:
        return await generate_pdf(body)
    except HTTPException as error:
        return PlainTextResponse(error.detail, error.status_code)


# Accept either pasted text or one upload per field, then return immediately after enqueueing.
@app.post("/jobs", status_code=202)
async def enqueue(request: WebRequest, jd: str = Form(""), resume: str = Form(""),
                  file: UploadFile | None = None, jd_file: UploadFile | None = None,
                  consent: bool = Form(False), channel: str = Form(""),
                  contact: str = Form(""), topic: str = Form("")):
    if (file and file.filename and resume.strip()) or (jd_file and jd_file.filename and jd.strip()):
        raise HTTPException(400, "Use either a file or text for each input.")
    if file and file.filename:
        resume = (await run_in_threadpool(ingest, file))["text"]
    if jd_file and jd_file.filename:
        jd = (await run_in_threadpool(ingest, jd_file))["text"]
    try:
        body = Request(resume=resume, jd=jd)
    except ValidationError:
        raise HTTPException(422, "Add a resume (up to 50,000 characters) or job description (up to 20,000).")
    if consent:
        contact = contact.strip()
        patterns = {"email": r"[^@\s]+@[^@\s]+\.[^@\s]+", "whatsapp": r"\+[1-9]\d{7,14}"}
        if (channel not in patterns or len(contact) > 254 or not re.fullmatch(patterns[channel], contact)
                or topic not in ("roadmap", "jobs", "guidance")):
            raise HTTPException(422, "Check your contact details and preferred updates.")
        await run_in_threadpool(subscribe, channel, contact, topic)
    return {"token": request.app.state.queue.submit(body)}


# Keep the access token out of URLs and server access logs.
@app.get("/jobs/current")
def current(request: WebRequest, token: str = Header(alias="X-Draft-Key")):
    job = request.app.state.queue.get(token)
    payload = {"status": job.status, "stage": job.stage, "error": job.error, "version": job.version}
    if job.status in ("ready", "failed") and job.document:
        payload.update(document=job.document, note=job.note, execution=job.report["execution"],
                       review={key: job.report[key] for key in (
                           "subject", "summary", "fit", "alignment", "sections", "recommendations",
                           "changes", "comparison")})
    return Response(json.dumps(payload), media_type="application/json", headers={"Cache-Control": "no-store"})


class Revision(BaseModel):
    message: str = Field(min_length=1, max_length=1500, pattern=r"\S")


# Queue an edit against the latest successfully rendered version.
@app.post("/jobs/revise", status_code=202)
async def revise_job(request: WebRequest, edit: Revision, token: str = Header(alias="X-Draft-Key")):
    request.app.state.queue.submit(None, token, edit.message.strip())
    return {"status": "queued"}


# Return the PDF and analysis from the exact run shown in the workspace.
@app.get("/jobs/download/{kind}")
def download_job(request: WebRequest, kind: str, token: str = Header(alias="X-Draft-Key")):
    job = request.app.state.queue.get(token)
    if not job.pdf or kind not in ("pdf", "json"):
        raise HTTPException(404, "Download unavailable.")
    data = job.pdf if kind == "pdf" else json.dumps(job.report, indent=2)
    return Response(data, media_type="application/" + kind, headers={
        "Cache-Control": "no-store", "Content-Disposition": f'attachment; filename="resume.{kind}"'})
