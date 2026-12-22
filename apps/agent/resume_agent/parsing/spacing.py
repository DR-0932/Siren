import re


# Count only intervening blank lines, excluding leading and trailing whitespace.
def measure_spacing(text: str) -> dict:
    lines = text.splitlines()
    occupied = [i for i, line in enumerate(lines) if line.strip()]
    gaps = [b - a - 1 for a, b in zip(occupied, occupied[1:])]
    # Sentence boundaries are heuristic. Same-line sentences have zero blank lines.
    sentences = [
        max(0, len(re.findall(r"\r\n|\r|\n", match.group())) - 1)
        for match in re.finditer(r"(?<=[.!?])\s+(?=\S)", text)
    ]
    return {
        "line_count": len(lines),
        "blank_lines": sum(gaps),
        "line_gaps": gaps,
        "paragraph_gaps": [gap for gap in gaps if gap],
        "sentence_gaps": sentences,
    }
