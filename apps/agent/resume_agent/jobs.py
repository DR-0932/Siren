"""Single-process work queue with short-lived private resume drafts."""

import asyncio
import logging
import secrets
import sqlite3
from contextlib import closing, contextmanager
from dataclasses import dataclass, field
from time import monotonic

from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool

from resume_agent.checkpoints import Checkpoint
from resume_agent.reporting.changes import inline_changes
from resume_agent.orchestration.workflow import Request, parse
from resume_agent.paths import ROOT
from resume_agent.rendering.resume_pdf import build_document, render_pdf


# Store only the opted-in contact, topic and consent time, separately from resume data.
def subscribe(channel, contact, topic):
    directory = ROOT / "data" / "contacts"
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    with closing(sqlite3.connect(directory / "subscriptions.db")) as db, db:
        db.execute("""CREATE TABLE IF NOT EXISTS subscriptions (
            channel TEXT, contact TEXT, topic TEXT, consented_at TEXT,
            PRIMARY KEY(channel, contact))""")
        db.execute(
            "INSERT OR REPLACE INTO subscriptions VALUES (?, ?, ?, CURRENT_TIMESTAMP)",
            (channel, contact, topic),
        )


@dataclass
class Job:
    body: Request
    status: str = "queued"
    stage: str = "Waiting in the queue"
    sections: list = field(default_factory=list)
    document: dict | None = None
    pdf: bytes | None = None
    report: dict | None = None
    inline_changes: list = field(default_factory=list)
    version: int = 0
    note: str = ""
    error: str = ""
    expires: float = 0


class JobQueue:
    # Initialize one bounded FIFO per application process.
    def __init__(self):
        self.pending = asyncio.Queue(maxsize=24)
        self.jobs = {}
        self.reserved = 0

    # Count in-flight subscription writes against both queue limits.
    def check_capacity(self, revision=False):
        if self.pending.qsize() + self.reserved >= self.pending.maxsize or (
            not revision and len(self.jobs) + self.reserved >= 100
        ):
            raise HTTPException(429, "Queue full. Please try again later.")

    # Release before synchronous submit, or on a failed contact write.
    @contextmanager
    def reserve(self):
        self.check_capacity()
        self.reserved += 1
        try:
            yield
        finally:
            self.reserved -= 1

    # Reserve a private identifier or enqueue a new revision of an existing draft.
    def submit(self, body, token=None, instruction=""):
        self.check_capacity(revision=bool(token))
        if token:
            job = self.get(token)
            if not job.document or job.status in ("queued", "processing"):
                raise HTTPException(409, "Wait for the current draft to finish.")
        else:
            token = secrets.token_urlsafe(32)
            job = self.jobs[token] = Job(body)
        job.status, job.stage, job.error = "queued", "Waiting in the queue", ""
        self.pending.put_nowait((token, instruction))
        return token

    # Resume a missing job under its server-owned token without replacing a live edit.
    def restore(self, token: str, saved: Checkpoint, instruction: str):
        existing = self.jobs.get(token)
        if existing and (
            existing.status in ("queued", "processing") or existing.expires > monotonic()
        ):
            raise HTTPException(409, "This draft is already active.")
        self.check_capacity(revision=bool(existing))
        self.jobs[token] = Job(
            body=saved.body,
            sections=saved.sections,
            document=saved.document,
            version=saved.version,
        )
        self.pending.put_nowait((token, instruction))

    # Reject expired links without disclosing any other user's jobs.
    def get(self, token):
        job = self.jobs.get(token)
        if not job or (job.status in ("ready", "failed") and job.expires <= monotonic()):
            raise HTTPException(404, "This draft has expired. Start a new resume.")
        return job

    # Discard drafts after one hour, even if no further requests arrive.
    async def expire(self):
        while True:
            await asyncio.sleep(60)
            for token, job in list(self.jobs.items()):
                if job.status in ("ready", "failed") and job.expires <= monotonic():
                    del self.jobs[token]

    # Publish the new document only when both the review and PDF have succeeded.
    async def work(self, run):
        while True:
            token, instruction = await self.pending.get()
            job = self.jobs[token]
            job.status = "processing"
            job.stage = "Applying your edit" if instruction else "Reading your details"
            try:
                async with asyncio.timeout(300):
                    draft, sections, change = await run(job.body, job, instruction)
                    job.stage = "Preparing the PDF"
                    pdf, _ = await run_in_threadpool(render_pdf, draft["document"])
                previous = job.document
                if previous is None and job.body.resume:
                    source = parse({"request": job.body})["sections"]
                    previous = build_document(source, range(1, len(source)), [], job.body.links)
                job.inline_changes = inline_changes(previous, draft["document"]) if previous else []
                job.pdf, job.document, job.sections = pdf, draft["document"], sections
                job.report, job.note = draft["report"], change
                job.version += 1
                job.status = "ready"
            except HTTPException as exc:
                job.error = str(exc.detail)
            except TimeoutError:
                job.error = "Processing timed out. Please try again."
            except Exception as exc:
                logging.error("Resume job failed: %s", type(exc).__name__)
                job.error = "Could not process the resume. Check your inputs and try again."
            finally:
                if job.error:
                    job.status = "failed"
                job.expires = monotonic() + 3600
                self.pending.task_done()
