"""Check that the standalone generator cannot bypass paid access."""

import os
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

from resume_agent.api import app


class GatewayBoundary(TestCase):
    # A draft key never substitutes for gateway authentication.
    def test_private_routes(self):
        secret = "synthetic-key-" * 4
        with patch.dict(os.environ, AGENT_SERVICE_KEY=secret), TestClient(app) as client:
            for path in (
                "/generate",
                "/generate/pdf",
                "/generate/report",
                "/generate/bundle",
                "/run",
                "/chat",
                "/jobs",
                "/jobs/revise",
                "/jobs/restore",
            ):
                with self.subTest(path=path):
                    self.assertEqual(client.post(path).status_code, 403)
            for path in ("/jobs/current", "/jobs/download/pdf", "/jobs/download/json"):
                with self.subTest(path=path):
                    response = client.get(path, headers={"X-Draft-Key": "guess"})
                    self.assertEqual(response.status_code, 403)
            headers = {"X-Agent-Service-Key": secret}
            self.assertEqual(client.get("/health/ready").status_code, 403)
            self.assertEqual(client.get("/health/ready", headers=headers).status_code, 204)
            self.assertEqual(client.get("/openapi.json", headers=headers).status_code, 200)

            for path in ("/", "/workspace", "/assets/app.js", "/docs", "/redoc"):
                with self.subTest(path=path):
                    self.assertEqual(client.get(path, headers=headers).status_code, 404)
            self.assertEqual(client.post("/run", headers=headers).status_code, 404)

    # An empty environment must not make an empty header valid.
    def test_missing_configuration(self):
        with patch.dict(os.environ, AGENT_SERVICE_KEY=""), TestClient(app) as client:
            self.assertEqual(client.post("/generate").status_code, 403)
