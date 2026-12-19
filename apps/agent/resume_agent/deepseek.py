"""Read credentials on each request and report provider failures without logging inputs."""
from contextvars import ContextVar
import logging
import os

import httpx
from dotenv import dotenv_values

from resume_agent.paths import ROOT

logger = logging.getLogger("uvicorn.error")
# Each graph invocation gets its own response list, shared only by its child tasks.
receipts: ContextVar[list[dict] | None] = ContextVar("deepseek_receipts", default=None)


class DeepSeekError(RuntimeError):
    def __init__(self, message, status=502):
        self.status = status
        super().__init__(message)


# Use process settings first, then the current agent .env, supporting the legacy key name.
async def complete(messages, purpose, timeout=55):
    env = dotenv_values(ROOT / ".env")
    key = (os.getenv("DEEPSEEK_API_KEY") or os.getenv("DEEPSEEK_API")
           or env.get("DEEPSEEK_API_KEY") or env.get("DEEPSEEK_API"))
    if not key or not key.strip():
        raise DeepSeekError("Set DEEPSEEK_API_KEY in apps/agent/.env.", 503)
    model = os.getenv("DEEPSEEK_MODEL") or env.get("DEEPSEEK_MODEL") or "deepseek-flash"
    logger.info("DeepSeek %s started, model=%s", purpose, model)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post("https://api.deepseek.com/chat/completions",
                headers={"Authorization": f"Bearer {key.strip()}"},
                json={"model": model, "response_format": {"type": "json_object"}, "messages": messages})
            response.raise_for_status()
    except httpx.HTTPStatusError as error:
        status = error.response.status_code
        logger.warning("DeepSeek %s HTTP %s", purpose, status)
        hint = {401: "Check the API key.", 402: "Check the account balance.",
                429: "Rate limited. Retry later.", 400: "Check the model and request settings."}
        raise DeepSeekError(f"DeepSeek returned HTTP {status}. {hint.get(status, 'Check the provider settings.')}") from error
    except httpx.TimeoutException as error:
        raise DeepSeekError("DeepSeek timed out. Please retry.", 504) from error
    except httpx.HTTPError as error:
        raise DeepSeekError("Cannot reach DeepSeek. Check network connectivity.") from error
    data = response.json()
    if not isinstance(data, dict):
        raise ValueError("Invalid provider response")
    content = data["choices"][0]["message"]["content"]
    if not all(isinstance(data.get(k), str) and data[k].strip() for k in ("id", "model")):
        raise DeepSeekError("Missing DeepSeek response ID or model. No PDF generated.")
    logger.info("DeepSeek %s HTTP %s, completion=%s", purpose, response.status_code, data["id"])
    calls = receipts.get()
    if calls is not None:
        calls.append({"purpose": purpose, "id": data["id"], "model": data["model"]})
    return content
