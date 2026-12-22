import json
from resume_agent.paths import VOCABULARY_DIR
import re
from pathlib import Path

CATALOG = Path(__file__).with_name("synonyms.json")
LEARNED = VOCABULARY_DIR / "learned_synonyms.json"


# Reload the trusted vocabulary so edits take effect on the next request.
def vocabulary():
    groups = json.loads(CATALOG.read_text(encoding="utf-8"))
    names = {
        alias.casefold(): skill for skill, aliases in groups.items() for alias in [skill, *aliases]
    }
    if LEARNED.exists():
        for skill, aliases in json.loads(LEARNED.read_text()).items():
            for alias in [skill, *aliases]:
                names.setdefault(alias.casefold(), skill)
    return names


# Match longest names first so React Native does not also count as React.
def extract(text, names):
    alternatives = "|".join(map(re.escape, sorted(names, key=len, reverse=True)))
    pattern = rf"(?<![\w+#])(?:{alternatives})(?![\w+#])"
    found = set()
    for match in re.finditer(pattern, text, re.I | re.ASCII):
        if match.group() == "go":
            continue
        found.add(names[match.group().casefold()])
    return found
