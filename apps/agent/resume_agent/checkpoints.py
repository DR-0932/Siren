"""Private state exchanged only with the authenticated gateway."""

from pydantic import BaseModel, Field

from resume_agent.orchestration.workflow import Request


class Checkpoint(BaseModel):
    body: Request
    sections: list[dict] = Field(min_length=1)
    document: dict
    version: int = Field(ge=1)
