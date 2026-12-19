"""Compare actual rendered source lines, independently of the model's edit description."""
from collections import Counter


# Use an occurrence number to keep repeated headings separate.
def indexed(sections):
    seen = Counter()
    result = {}
    for section in sections:
        title = section["title"] or "Header"
        seen[title] += 1
        result[title, seen[title]] = section["lines"]
    return result


# Match identical lines first so reordered bullets are never reported as new claims.
def changes(before, after):
    old, new = indexed(before), indexed(after)
    items = []
    earlier = [key for key in old if key in new and key[0] != "Header"]
    later = [key for key in new if key in old and key[0] != "Header"]
    if earlier != later:
        items.append({"title": "Section order", "kind": "Reordered",
                      "before": [" → ".join(k[0] for k in earlier)],
                      "after": [" → ".join(k[0] for k in later)]})
    for key in dict.fromkeys([*new, *old]):
        left, right = old.get(key, []), new.get(key, [])
        if left == right:
            continue
        title = key[0] if key[1] == 1 else f"{key[0]} ({key[1]})"
        if Counter(left) == Counter(right):
            kind = "Reordered"
        else:
            previous, current = Counter(left), Counter(right)
            left = list((previous - current).elements())
            right = list((current - previous).elements())
            kind = "Changed" if left and right else "Added" if right else "Removed"
        items.append({"title": title, "kind": kind, "before": left, "after": right})
    return items
