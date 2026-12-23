"""Exercise revision retries and network failures without a provider account."""

import os
from copy import deepcopy
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

import httpx

from resume_agent.deepseek import DeepSeekError
from resume_agent.orchestration.revision import revise


class RevisionFailures(IsolatedAsyncioTestCase):
    # Make changes to the previous verified draft observable after each failure.
    def setUp(self):
        self.prior = [
            {"title": "Header", "lines": ["Alex Example"]},
            {"title": "Experience", "lines": ["Built 3 tools in 2024"]},
        ]
        self.state = {
            "prior": deepcopy(self.prior),
            "instruction": "Use a stronger verb",
        }

    # A malformed reply gets one chance to recover.
    async def test_recovery(self):
        valid = '{"replacements":[{"index":1,"lines":["Developed 3 tools in 2024"]}]}'
        with patch(
            "resume_agent.orchestration.revision.complete",
            side_effect=["invalid", valid],
        ) as model:
            result = await revise(self.state)
        self.assertEqual(model.await_count, 2)
        self.assertEqual(result["sections"][1]["lines"], ["Developed 3 tools in 2024"])
        self.assertEqual(self.state["prior"], self.prior)

    # Repeated invalid sections must stop before an unverified draft is returned.
    async def test_exhaustion(self):
        invalid = '{"replacements":[{"index":99,"lines":["Unknown"]}]}'
        with patch(
            "resume_agent.orchestration.revision.complete", return_value=invalid
        ) as model:
            with self.assertRaises(DeepSeekError):
                await revise(self.state)
        self.assertEqual(model.await_count, 2)
        self.assertEqual(self.state["prior"], self.prior)

    # A transport timeout must not be retried as a formatting error.
    async def test_timeout(self):
        with (
            patch.dict(os.environ, DEEPSEEK_API_KEY="synthetic"),
            patch.object(
                httpx.AsyncClient, "post", side_effect=httpx.ReadTimeout("fixture")
            ) as post,
        ):
            with self.assertRaises(DeepSeekError) as caught:
                await revise(self.state)
        self.assertEqual(caught.exception.status, 504)
        post.assert_awaited_once()
        self.assertEqual(self.state["prior"], self.prior)
