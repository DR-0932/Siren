import json
import os
import secrets
import logging
import asyncio
import re
from contextlib import asynccontextmanager, suppress
from typing import Annotated
import sqlite3
from fastapi import Header, Request as WebRequest
from resume_agent.jobs import JobQueue, subscribe
from resume_agent.checkpoints import Checkpoint
from zipfile import ZipFile
from io import BytesIO

from fastapi import FastAPI, Form, HTTPException, UploadFile
from fastapi.responses import Response, StreamingResponse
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
    workers = app.state.workers = [
        asyncio.create_task(queue.work(run_agent)),
        asyncio.create_task(queue.expire()),
    ]
    try:
        yield
    finally:
        for task in workers:
            task.cancel()
        await asyncio.gather(*workers, return_exceptions=True)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)


# Only the authenticated Express gateway may retrieve or generate real output.
@app.middleware("http")
async def require_gateway(request: WebRequest, call_next):
    expected = os.getenv("AGENT_SERVICE_KEY", "")
    received = request.headers.get("x-agent-service-key", "")
    if len(expected) < 32 or not secrets.compare_digest(received.encode(), expected.encode()):
        return Response(status_code=403)
    return await call_next(request)


# Check worker liveness behind the same private gateway as generation requests.
@app.get("/health/ready", include_in_schema=False)
async def ready():
    healthy = all(not worker.done() for worker in app.state.workers)
    return Response(status_code=204 if healthy else 503)


# Run the resume workflow and return the reviewed draft.
@app.post("/generate")
async def generate(body: Request):
    draft, _, _ = await run_agent(body)
    return draft


# Expose live node completion to the queue without changing the direct API.
async def run_agent(body, job=None, instruction="", progress=None):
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
                if progress is not None:
                    progress.put_nowait(node)
                logging.getLogger("uvicorn.error").info("LangGraph completed %s", node)
                if job:
                    job.stage = {
                        "parse": "Matching your experience",
                        "draft_from_jd": "Reviewing the draft",
                        "evaluate": "Reviewing your resume",
                        "propose": "Checking the section order",
                        "render": "Checking skills and matches",
                        "revise": "Reviewing your changes",
                    }.get(node, job.stage)
                if node == "render":
                    sections = values["prior"]
                if node == "revise":
                    change = values["clarification"]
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
def ingest(file: UploadFile, password: Annotated[str | None, Form()] = None):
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
    request = Request(resume=body.message, jd=body.jd)

    # Publish real graph progress and release draft text only after verified review.
    async def events():
        progress = asyncio.Queue()

        # Wake the stream on completion, including errors before the first node.
        async def produce():
            try:
                return await run_agent(request, progress=progress)
            finally:
                progress.put_nowait(None)

        task = asyncio.create_task(produce())
        try:
            yield 'data: {"type":"progress","stage":"started"}\n\n'
            while (node := await progress.get()) is not None:
                yield "data: " + json.dumps({"type": "progress", "stage": node}) + "\n\n"
            result, _, _ = await task
            for line in result["text"].splitlines(keepends=True):
                yield "data: " + json.dumps({"type": "token", "text": line}) + "\n\n"
            yield 'data: {"type":"done"}\n\n'
        except HTTPException as error:
            yield (
                "data: "
                + json.dumps({"type": "error", "status": error.status_code, "detail": error.detail})
                + "\n\n"
            )
        except Exception:
            logging.error("Chat generation failed")
            yield 'data: {"type":"error","detail":"Generation failed"}\n\n'
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError, Exception):
                await task

    return StreamingResponse(events(), media_type="text/event-stream")


# Apply the same rendering errors to PDF and ZIP downloads.
async def render_draft(draft):
    try:
        return await run_in_threadpool(render_pdf, draft["document"])
    except ValueError as error:
        raise HTTPException(422, "Could not create a readable resume") from error
    except Exception as error:
        logging.error("PDF rendering failed: %s", type(error).__name__)
        raise HTTPException(503, "PDF rendering unavailable") from error


# Generate a PDF from the same validated source and ranking used for text drafts.
@app.post("/generate/pdf")
async def generate_pdf(body: Request):
    draft = await generate(body)
    data, pages = await render_draft(draft)
    return Response(
        data,
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="resume.pdf"',
            "Cache-Control": "no-store",
            "X-Page-Count": str(pages),
            "X-Resume-Mode": "model",
            "X-Agent-Execution": json.dumps(draft["report"]["execution"]),
        },
    )


# Download the exact report for this generation without shared output filenames.
@app.post("/generate/report")
async def generate_report(body: Request):
    draft = await generate(body)
    return Response(
        json.dumps(draft["report"], indent=2),
        media_type="application/json",
        headers={
            "Content-Disposition": 'attachment; filename="report.json"',
            "Cache-Control": "no-store",
        },
    )


# Produce both artifacts from one agent invocation so scores describe the same draft.
@app.post("/generate/bundle")
async def generate_bundle(body: Request):
    draft = await generate(body)
    data, pages = await render_draft(draft)
    output = BytesIO()
    with ZipFile(output, "w") as bundle:
        bundle.writestr("resume.pdf", data)
        bundle.writestr("report.json", json.dumps({**draft["report"], "pages": pages}, indent=2))
    return Response(
        output.getvalue(),
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="resume.zip"',
            "Cache-Control": "no-store",
        },
    )


# Accept either pasted text or one upload per field, then return immediately after enqueueing.
@app.post("/jobs", status_code=202)
async def enqueue(
    request: WebRequest,
    jd: str = Form(""),
    resume: str = Form(""),
    file: UploadFile | None = None,
    jd_file: UploadFile | None = None,
    consent: bool = Form(False),
    channel: str = Form(""),
    contact: str = Form(""),
    topic: str = Form(""),
):
    if (file and file.filename and resume.strip()) or (jd_file and jd_file.filename and jd.strip()):
        raise HTTPException(400, "Use either a file or text for each input.")
    links = []
    if file and file.filename:
        uploaded = await run_in_threadpool(ingest, file)
        resume = uploaded["text"]
        links = uploaded.get("links", [])
    if jd_file and jd_file.filename:
        jd = (await run_in_threadpool(ingest, jd_file))["text"]
    try:
        body = Request(resume=resume, jd=jd, links=links)
    except ValidationError:
        raise HTTPException(
            422, "Add a resume (up to 50,000 characters) or job description (up to 20,000)."
        )
    if consent:
        contact = contact.strip()
        patterns = {"email": r"[^@\s]+@[^@\s]+\.[^@\s]+", "whatsapp": r"\+[1-9]\d{7,14}"}
        if (
            channel not in patterns
            or len(contact) > 254
            or not re.fullmatch(patterns[channel], contact)
            or topic not in ("roadmap", "jobs", "guidance")
        ):
            raise HTTPException(422, "Check your contact details and preferred updates.")
    queue = request.app.state.queue
    if consent:
        with queue.reserve():
            try:
                await run_in_threadpool(subscribe, channel, contact, topic)
            except (OSError, sqlite3.Error) as error:
                raise HTTPException(503, "Could not save contact preferences.") from error
    return {"token": queue.submit(body)}


# Keep the access token out of URLs and server access logs.
@app.get("/jobs/current")
def current(request: WebRequest, token: str = Header(alias="X-Draft-Key")):
    job = request.app.state.queue.get(token)
    payload = {"status": job.status, "stage": job.stage, "error": job.error, "version": job.version}
    if job.status in ("ready", "failed") and job.document and job.report:
        payload.update(
            checkpoint=Checkpoint(
                body=job.body, sections=job.sections, document=job.document, version=job.version
            ).model_dump(),
            document=job.document,
            inlineChanges=job.inline_changes,
            note=job.note,
            execution=job.report["execution"],
            review={
                key: job.report[key]
                for key in (
                    "subject",
                    "skills",
                    "fit",
                    "alignment",
                    "sections",
                    "changes",
                    "comparison",
                    "resources",
                )
            },
        )
    return Response(
        json.dumps(payload), media_type="application/json", headers={"Cache-Control": "no-store"}
    )


class Revision(BaseModel):
    message: str = Field(min_length=1, max_length=1500, pattern=r"\S")


# Queue an edit against the latest successfully rendered version.
@app.post("/jobs/revise", status_code=202)
async def revise_job(request: WebRequest, edit: Revision, token: str = Header(alias="X-Draft-Key")):
    request.app.state.queue.submit(None, token, edit.message.strip())
    return {"status": "queued"}


class RestoredRevision(Revision):
    checkpoint: Checkpoint


# Accept saved state only on the service-authenticated internal route.
@app.post("/jobs/restore", status_code=202)
async def restore_job(
    request: WebRequest, edit: RestoredRevision, token: str = Header(alias="X-Draft-Key")
):
    request.app.state.queue.restore(token, edit.checkpoint, edit.message.strip())
    return {"status": "queued"}


# Return the PDF and analysis from the exact run shown in the workspace.
@app.get("/jobs/download/{kind}")
def download_job(request: WebRequest, kind: str, token: str = Header(alias="X-Draft-Key")):
    job = request.app.state.queue.get(token)
    if not job.pdf or kind not in ("pdf", "json"):
        raise HTTPException(404, "Download unavailable.")
    data = job.pdf if kind == "pdf" else json.dumps(job.report, indent=2)
    return Response(
        data,
        media_type="application/" + kind,
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": f'attachment; filename="resume.{kind}"',
        },
    )
