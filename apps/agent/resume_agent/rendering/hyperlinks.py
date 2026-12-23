"""Bind trusted source links to the final layout, independently of model ranking."""

import re
from dataclasses import dataclass, field

from resume_agent.parsing.hyperlinks import normalized, safe_url

LINK = re.compile(r"https?://[^\s<>|]+|[\w.+-]+@[\w.-]+\.\w+", re.I)


@dataclass
class Fragment:
    text: str
    context: str
    runs: list
    spans: list = field(default_factory=list)


# Keep all original text fields intact for comparison, editing and older clients.
def fragments(document):
    document["headerRuns"] = [[] for _ in document["header"]]
    for i, text in enumerate(document["header"]):
        yield Fragment(text, text, document["headerRuns"][i])
    for section in document["sections"]:
        section["titleRuns"] = []
        yield Fragment(section["title"], section["title"], section["titleRuns"])
        for row in section["rows"]:
            prefix = row["label"] + ": " if row["label"] else ""
            context = normalized(prefix + row["text"] + " " + row["right"])
            for key in ("label", "text", "right"):
                if row[key]:
                    runs = row.setdefault("runs", {}).setdefault(key, [])
                    yield Fragment(row[key], context, runs)


# Prioritize full line matches before falling back to a unique visible label.
def bind(parts, link):
    matches = []
    for part in parts:
        if not part.text:
            continue
        for match in re.finditer(re.escape(link.label), part.text):
            start, end = match.span()
            if any(start < b and end > a for a, b, _ in part.spans):
                continue
            context = normalized(part.context)
            exact = bool(link.context and link.context in context)
            matches.append((exact, part, start, end))
    if not matches:
        return False
    candidates = [match for match in matches if match[0]] or matches
    if len(candidates) > 1 and not candidates[0][0]:
        return False
    _, part, start, end = candidates[0]
    part.spans.append((start, end, link.url))
    return True


# Keep sentence punctuation outside literal URLs while preserving balanced parentheses.
def literal_links(text):
    for match in LINK.finditer(text):
        label = match.group().rstrip(".,;:!?")
        for left, right in (("(", ")"), ("[", "]")):
            while label.endswith(right) and label.count(right) > label.count(left):
                label = label[:-1]
        url = label if "://" in label else "mailto:" + label
        if safe_url(url):
            yield match.start(), match.start() + len(label), url


# Produce one shared sequence of plain text and external anchors for React and Jinja.
def make_runs(part):
    for start, end, url in literal_links(part.text):
        if not any(start < b and end > a for a, b, _ in part.spans):
            part.spans.append((start, end, url))
    cursor = 0
    for start, end, url in sorted(part.spans):
        if start > cursor:
            part.runs.append({"text": part.text[cursor:start]})
        part.runs.append({"text": part.text[start:end], "url": url})
        cursor = end
    if cursor and cursor < len(part.text):
        part.runs.append({"text": part.text[cursor:]})


# Keep unpositioned or ambiguous targets discoverable instead of guessing a project.
def attach_links(document, links):
    parts = list(fragments(document))
    for link in sorted(links, key=lambda item: len(item.context), reverse=True):
        bind(parts, link)
    for part in parts:
        make_runs(part)
    used = {url for part in parts for _, _, url in part.spans}
    missing = list(dict.fromkeys(link.url for link in links if link.url not in used))
    if missing:
        rows = []
        for url in missing:
            text = url.removeprefix("mailto:")
            rows.append(
                {
                    "kind": "body",
                    "label": "",
                    "right": "",
                    "text": text,
                    "runs": {"text": [{"text": text, "url": url}]},
                }
            )
        document["sections"].append({"title": "Links", "rows": rows})
    return document
