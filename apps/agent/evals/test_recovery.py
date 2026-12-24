"""Check queue persistence boundaries without running a generation."""

from time import monotonic
from unittest import TestCase

from fastapi import HTTPException

from resume_agent.checkpoints import Checkpoint
from resume_agent.jobs import JobQueue
from resume_agent.orchestration.workflow import Request


class Recovery(TestCase):
    # The same checkpoint must work after process loss and after in-memory expiry.
    def test_restore(self):
        saved = Checkpoint(
            body=Request(resume="Alex Example", jd="Designer"),
            sections=[{"title": "Header", "lines": ["Alex Example"]}],
            version=3,
            document={"header": ["Alex Example"], "sections": []},
        )
        for expired in (False, True):
            with self.subTest(expired=expired):
                queue = JobQueue()
                token = "private-fixture"
                if expired:
                    token = queue.submit(saved.body)
                    queue.pending.get_nowait()
                    queue.jobs[token].status = "ready"
                    queue.jobs[token].expires = monotonic() - 1
                queue.restore(token, saved, "Update summary")
                job = queue.get(token)
                self.assertEqual(job.version, 3)
                self.assertEqual(job.body, saved.body)
                self.assertEqual(job.document, saved.document)
                self.assertEqual(job.sections, saved.sections)
                with self.assertRaises(HTTPException) as conflict:
                    queue.restore(token, saved, "Overlapping edit")
                self.assertEqual(conflict.exception.status_code, 409)
                self.assertEqual(queue.pending.qsize(), 1)
                self.assertEqual(queue.pending.get_nowait(), (token, "Update summary"))
