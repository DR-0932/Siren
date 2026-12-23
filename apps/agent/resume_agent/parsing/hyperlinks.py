"""Keep destinations separate from model-visible text and from job descriptions."""

import re
import unicodedata
from urllib.parse import urlsplit

from pydantic import BaseModel, Field, field_validator


# Accept external web links and simple email addresses only, never file or script actions.
def safe_url(value: str) -> bool:
    if not value or len(value) > 4096 or re.search(r"[\s\\\x00-\x1f\x7f]", value):
        return False
    if re.fullmatch(r"mailto:[^@?]+@[^@?]+", value, re.I):
        return True
    try:
        parts = urlsplit(value)
        return (
            parts.scheme in {"http", "https"}
            and bool(parts.hostname)
            and parts.username is None
            and parts.password is None
            and parts.port != 0
        )
    except ValueError:
        return False


class SourceLink(BaseModel):
    label: str = Field(min_length=1)
    url: str
    context: str

    # Validate metadata again when a checkpoint or direct API request is loaded.
    @field_validator("url")
    @classmethod
    def validate_url(cls, value):
        if not safe_url(value):
            raise ValueError("Unsupported link")
        return value


# Normalize presentation differences without changing the actual destination.
def normalized(text):
    return " ".join(unicodedata.normalize("NFKC", text).split())


# Ignore malformed annotations without discarding the candidate's visible text.
def add_link(links, label, url, context):
    if isinstance(url, str) and safe_url(url.strip()) and normalized(label):
        links.append(
            SourceLink(label=normalized(label), url=url.strip(), context=normalized(context))
        )
