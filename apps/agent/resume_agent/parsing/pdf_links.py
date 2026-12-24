"""Match PDF link rectangles to words without opening any destination."""

import logging
import subprocess
from xml.etree import ElementTree

from resume_agent.parsing.hyperlinks import add_link, safe_url

logger = logging.getLogger(__name__)


# Transform annotation coordinates into Poppler's top-left, rotated page coordinates.
def bounds(page, rect):
    box = page.mediabox
    width, height = float(box.width), float(box.height)
    points = []
    for x, y in (rect[:2], rect[2:]):
        x, y = float(x) - float(box.left), float(box.top) - float(y)
        for _ in range(page.rotation % 360 // 90):
            x, y = height - y, x
            width, height = height, width
        points.append((x, y))
        width, height = float(box.width), float(box.height)
    left, right = sorted(point[0] for point in points)
    top, bottom = sorted(point[1] for point in points)
    return left, top, right, bottom


# Read URI actions only. Other PDF actions cannot be represented as web links.
def annotations(page):
    found = set()
    for ref in page.annotations or []:
        try:
            item = ref.get_object()
            if item.get("/Subtype") != "/Link" or "/A" not in item:
                continue
            action = item["/A"]
            url = action.get("/URI")
            if action.get("/S") == "/URI" and isinstance(url, str) and safe_url(url):
                found.add((*bounds(page, item["/Rect"]), str(url)))
        except (AttributeError, KeyError, TypeError, ValueError, IndexError):
            continue
    return sorted(found, key=lambda item: (item[1], item[0]))


# Collect words by line so adjacent projects with identical labels stay distinct.
def word_lines(page):
    for line in page.iterfind(".//{*}line"):
        words = []
        for word in line.iterfind("{*}word"):
            x = (float(word.get("xMin")) + float(word.get("xMax"))) / 2
            y = (float(word.get("yMin")) + float(word.get("yMax"))) / 2
            words.append((x, y, word.text or ""))
        yield words


# Use a single bounded Poppler invocation for all pages with annotations.
def pdf_links(reader, data):
    regions = [annotations(page) for page in reader.pages]
    if not any(regions):
        return []
    links = []
    try:
        if reader.is_encrypted:
            raise ValueError("Position data unavailable")
        output = subprocess.run(
            ["pdftotext", "-bbox-layout", "-enc", "UTF-8", "-", "-"],
            input=data,
            capture_output=True,
            check=True,
            timeout=15,
        )
        pages = ElementTree.fromstring(output.stdout).findall(".//{*}page")
        if len(pages) != len(regions):
            raise ValueError("Page count mismatch")
        for page, targets in zip(pages, regions):
            if not targets:
                continue
            lines = list(word_lines(page))
            for left, top, right, bottom, url in targets:
                matched = False
                for words in lines:
                    label = " ".join(
                        t for x, y, t in words if left <= x <= right and top <= y <= bottom
                    )
                    if label:
                        add_link(links, label, url, " ".join(t for _, _, t in words))
                        matched = True
                if not matched:
                    add_link(links, url, url, "")
    except (OSError, subprocess.SubprocessError, ElementTree.ParseError, ValueError, TypeError):
        logger.warning("PDF link positioning unavailable. Retaining standalone destinations.")
        links = []
        for targets in regions:
            for *_, url in targets:
                add_link(links, url, url, "")
    return links
