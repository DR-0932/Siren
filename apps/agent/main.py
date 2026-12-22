"""Stable ASGI entry point for uvicorn main:app."""

from resume_agent.api import app

__all__ = ["app"]
