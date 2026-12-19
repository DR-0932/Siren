import json
from resume_agent.paths import VOCABULARY_DIR
import re

from pydantic import BaseModel, Field

from .skills import extract, vocabulary

PENDING = VOCABULARY_DIR / "pending_aliases.jsonl"
TEMPLATES = {"classic": "\n\n", "compact": "\n"}


class Alias(BaseModel):
    skill: str = Field(max_length=50)
    alias: str = Field(max_length=40)


# Suggest only unknown spellings for unmatched skills, separate from verified scores.
def judge_context(report):
    return {"direct_match": report}


# Require a literal token in the opposite document and an existing canonical name.
def suggestions(aliases, report, resume, jd):
    names = vocabulary()
    found = []
    for item in aliases:
        alias = item.alias.strip().casefold()
        if alias in names or not re.fullmatch(r"[a-z][a-z0-9.+#/-]{1,39}", alias):
            continue
        if item.skill in report["missing"]:
            source = resume
        elif item.skill in names.values() and item.skill not in report["matched"]:
            source = jd
            if item.skill not in extract(resume, names):
                continue
        else:
            continue
        pair = {"skill": item.skill, "alias": alias}
        if re.search(rf"(?<!\w){re.escape(alias)}(?!\w)", source, re.I) and pair not in found:
            found.append(pair)
    return found


# Serialize writes across local workers. Pending suggestions never affect trusted scores.
def save_pending(pairs):
    import fcntl

    if not pairs:
        return
    PENDING.parent.mkdir(parents=True, exist_ok=True)
    with PENDING.open("a+", encoding="utf-8") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        stream.seek(0)
        seen = set(stream.read().splitlines())
        for pair in pairs:
            line = json.dumps(pair, sort_keys=True)
            if line not in seen:
                stream.write(line + "\n")
                seen.add(line)
        stream.flush()
