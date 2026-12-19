import re
import unicodedata
from collections import Counter


# Normalize extracted text while keeping section headings and bullets on separate lines.
def clean_page_text(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).replace("\x00", "").replace("\xa0", " ")
    text = re.sub(r"[ \t]*\n[ \t]*", "\n", text)
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    text = re.sub(r"(?<!\n)\n(?=[a-z])", " ", text)
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


# Match changing page numbers across otherwise identical headers or footers.
def line_key(line: str) -> str:
    return re.sub(r"\d+", "#", line.strip().lower())


# Compare only page edges so repeated skills and other body text survive.
def remove_repeated_lines(pages: list[str], min_ratio: float = 0.5) -> list[str]:
    if len(pages) < 3:
        return pages
    rows = [page.strip().split("\n") for page in pages]
    for edge in (0, -1):
        counts = Counter(line_key(lines[edge]) for lines in rows if len(lines) > 1)
        for lines in rows:
            key = line_key(lines[edge])
            if len(lines) > 1 and 0 < len(key) < 100 and counts[key] / len(rows) >= min_ratio:
                lines.pop(edge)
    return ["\n".join(lines) for lines in rows]
