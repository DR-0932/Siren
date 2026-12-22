"""Compare actual rendered source lines, independently of the model's edit description."""

from collections import Counter
from difflib import SequenceMatcher
import re


# Use an occurrence number to keep repeated headings separate.
def indexed(sections):
    seen = Counter()
    result = {}
    for section in sections:
        title = section["title"] or "Header"
        seen[title] += 1
        result[title, seen[title]] = section["lines"]
    return result


# Keep shared words visible while emphasizing only changed spans in a line.
def word_diff(before, after):
    left, right = (re.findall(r"\w+|\s+|[^\w\s]", text) for text in (before, after))
    parts = {"before": [], "after": []}
    for tag, i, j, k, end in SequenceMatcher(None, left, right).get_opcodes():
        for side, tokens in (("before", left[i:j]), ("after", right[k:end])):
            if tokens:
                parts[side].append({"text": "".join(tokens), "changed": tag != "equal"})
    return parts


# Match identical lines first so reordered bullets are never reported as new claims.
def changes(before, after):
    old, new = indexed(before), indexed(after)
    items = []
    earlier = [key for key in old if key in new and key[0] != "Header"]
    later = [key for key in new if key in old and key[0] != "Header"]
    if earlier != later:
        items.append(
            {
                "title": "Section order",
                "kind": "Reordered",
                "before": [" → ".join(k[0] for k in earlier)],
                "after": [" → ".join(k[0] for k in later)],
            }
        )
    for key in dict.fromkeys([*new, *old]):
        left, right = old.get(key, []), new.get(key, [])
        if left == right:
            continue
        title = key[0] if key[1] == 1 else f"{key[0]} ({key[1]})"
        previous, current = Counter(left), Counter(right)
        common = previous & current

        # Preserve original line order even when a section contains duplicates.
        def partition(lines):
            remaining = common.copy()
            shared, unique = [], []
            for line in lines:
                if remaining[line]:
                    remaining[line] -= 1
                    shared.append(line)
                else:
                    unique.append(line)
            return shared, unique

        original, removed = partition(left)
        revised, added = partition(right)
        if original != revised:
            items.append(
                {"title": title, "kind": "Reordered", "before": original, "after": revised}
            )
        if removed or added:
            kind = "Changed" if removed and added else "Added" if added else "Removed"
            item = {"title": title, "kind": kind, "before": removed, "after": added}
            if len(removed) == len(added) == 1:
                item["spans"] = word_diff(removed[0], added[0])
            items.append(item)
    return items


# Mirror the preview's header, heading and row order so edits have stable DOM anchors.
def preview_lines(document):
    yield from document["header"]
    for section in document["sections"]:
        if section["title"]:
            yield section["title"]
        for row in section["rows"]:
            label = f"{row['label']}: " if row.get("label") else ""
            yield (label + row["text"] + " " + row.get("right", "")).strip()


# Attach deleted lines to the next visible row, or to the end of the paper.
def inline_changes(before, after):
    old, new = list(preview_lines(before)), list(preview_lines(after))
    return [
        {"start": start, "end": end, "previous": old[i:j]}
        for tag, i, j, start, end in SequenceMatcher(None, old, new, autojunk=False).get_opcodes()
        if tag != "equal"
    ]
