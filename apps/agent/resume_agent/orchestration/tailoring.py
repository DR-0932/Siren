"""Prioritize supplied evidence before assigning document styles and line IDs."""

import re
from itertools import groupby

from resume_agent.scoring.skills import extract, vocabulary

BULLET = re.compile(r"^[-*•]\s+")
STOP = set(
    "with from years year have work will skills experience using required preferred "
    "your this that team must ability role and for the you our are".split()
)


# Include domain language even when the skill dictionary does not cover a role.
def terms(text):
    return set(re.findall(r"\b[\w-]{3,}\b", text.casefold())) - STOP


# Reorder clear comma-separated lists without separating labels or parenthesized items.
def skill_line(line, rank):
    label, colon, values = line.partition(":")
    if not colon:
        values, label = line, ""
    if not values.strip() or any(c in values for c in "()[];") or BULLET.match(line):
        return line
    parts = [item.strip() for item in values.split(",")]
    if len(parts) < 2 or any(not item or len(item.split()) > 4 for item in parts):
        return line
    return (label + ": " if colon else "") + ", ".join(sorted(parts, key=rank, reverse=True))


# Move complete projects only when each has a heading and a contiguous bullet list.
def rank_entries(lines, projects, rank):
    groups = []
    for bullets, run in groupby(lines, key=lambda line: bool(BULLET.match(line))):
        block = list(run)
        if bullets:
            block.sort(key=rank, reverse=True)
        groups.append((bullets, block))
    if (
        projects
        and groups
        and not groups[0][0]
        and groups[-1][0]
        and all(len(block) <= 2 for bullets, block in groups if not bullets)
    ):
        entries = [head + body for (_, head), (_, body) in zip(groups[::2], groups[1::2])]
        entries.sort(key=lambda entry: rank(" ".join(entry)), reverse=True)
        return [line for entry in entries for line in entry]
    return [line for _, group in groups for line in group]


# Stable ties preserve source order. Never move bullets across jobs or add JD text.
def tailor(sections, jd):
    names = vocabulary()
    skills, keywords = extract(jd, names), terms(jd)

    # Prefer distinct recognized skills, then shared vocabulary.
    def rank(text):
        return len(skills & extract(text, names)), len(keywords & terms(text))

    result = [sections[0]]
    for section in sections[1:]:
        title, lines = section["title"].casefold(), section["lines"]
        if title.endswith("skills"):
            lines = [skill_line(line, rank) for line in lines]
            lines.sort(key=rank, reverse=True)
        elif title.endswith(("experience", "projects", "work history")):
            lines = rank_entries(lines, title.endswith("projects"), rank)
        result.append({**section, "lines": lines})

    # Keep introductions first and rank remaining sections by evidence for offline use.
    def priority(index):
        section = result[index]
        intro = section["title"].casefold().endswith(("summary", "profile", "objective"))
        return intro, rank(" ".join(section["lines"]))

    return result, sorted(range(1, len(result)), key=priority, reverse=True)
