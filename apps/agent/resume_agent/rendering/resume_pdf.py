"""The model can assign presentation roles, never markup or new resume claims."""

import re
from io import BytesIO
from pathlib import Path
from typing import Literal

from jinja2 import Environment, FileSystemLoader, StrictUndefined
from pydantic import BaseModel, Field
from pypdf import PdfReader
from weasyprint import HTML

TEMPLATE = Environment(
    loader=FileSystemLoader(Path(__file__).parent / "templates"),
    autoescape=True,
    undefined=StrictUndefined,
).get_template("resume.html")
LINK = re.compile(r"https?://[^\s<>|]+|[\w.+-]+@[\w.-]+\.\w+", re.I)


class Style(BaseModel):
    section: int = Field(ge=1)
    line: int = Field(ge=1)
    kind: Literal["entry", "detail", "bullet", "body"]


# Create links only for literal web addresses and emails supplied by the candidate.
def links(text):
    start = 0
    for match in LINK.finditer(text):
        yield text[start : match.start()], None
        label = match.group()
        url = label if "://" in label else "mailto:" + label
        yield label, url
        start = match.end()
    yield text[start:], None


# Infer presentation from explicit bullets, category labels and tab-separated columns.
def make_row(line, kind=None):
    columns = re.split(r"\t+| {3,}", line, maxsplit=1)
    left, right = columns if len(columns) == 2 else (line, "")
    if re.match(r"^[-*•]\s+", left):
        kind = "bullet"
        left = left[1:].strip()
    elif not kind:
        kind = "entry" if right else "body"
    label = ""
    if kind == "body" and re.match(r"^[^:]{1,32}:\s+", left):
        label, left = left.split(":", 1)
    return {"kind": kind, "text": left.strip(), "right": right, "label": label}


# Keep every source line and apply styles by original section and line number.
def build_document(sections, order, styles):
    roles = {(s.section, s.line): s.kind for s in styles}
    header = sections[0]["lines"]
    is_name = bool(header and len(header[0]) <= 65 and not LINK.search(header[0]))
    limit = int(is_name)

    while limit < len(header) and re.search(r"@|https?://|\d[\d ()+-]{6,}|\|", header[limit]):
        limit += 1
    body = []

    if header[limit:]:
        body.append({"title": "", "rows": [make_row(line) for line in header[limit:]]})

    for index in order:
        section = sections[index]
        rows = [make_row(line, roles.get((index, n))) for n, line in enumerate(section["lines"], 1)]

        for previous, row in zip(rows, rows[1:]):
            if (
                previous["kind"] == "entry"
                and row["kind"] != "bullet"
                and (
                    section["title"].lower() == "education"
                    or (row["right"] and not re.search(r"\d|https?://", row["right"]))
                    or (row["text"].count(",") >= 2 and len(row["text"]) < 100)
                )
            ):
                row["kind"] = "detail"
        if rows:
            body.append({"title": section["title"], "rows": rows})
    return {"header": header[:limit], "is_name": is_name, "sections": body}


# Paginate naturally and reject empty output before returning a downloadable file.
def render_pdf(document):
    html = TEMPLATE.render(**document, links=links)
    data = HTML(string=html).write_pdf()
    pages = PdfReader(BytesIO(data)).pages
    if not pages or any(not page.extract_text().strip() for page in pages):
        raise ValueError("Empty resume page")
    return data, len(pages)
