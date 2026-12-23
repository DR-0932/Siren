import logging
import subprocess
from io import BytesIO

from pypdf import PdfReader
from pypdf.errors import PdfReadError

from resume_agent.parsing.pdf_cleanup import clean_page_text, remove_repeated_lines
from resume_agent.parsing.pdf_links import pdf_links
from resume_agent.parsing.spacing import measure_spacing

logger = logging.getLogger(__name__)
MIN_CHARS_PER_PAGE = 20


# Read a PDF upload and measure each page before collapsing its whitespace.
def load_pdf(data: bytes, password: str | None = None) -> dict:
    try:
        reader = PdfReader(BytesIO(data))
    except PdfReadError as error:
        raise ValueError("Unreadable PDF") from error
    if reader.is_encrypted and not reader.decrypt(password or ""):
        raise ValueError("Invalid PDF password")

    # Poppler recovers word boundaries between separately drawn bold/italic glyphs.
    raw = []
    if not reader.is_encrypted:
        try:
            output = subprocess.run(
                ["pdftotext", "-layout", "-enc", "UTF-8", "-", "-"],
                input=data,
                capture_output=True,
                timeout=15,
                check=True,
            )
            extracted = output.stdout.decode().split("\f")
            if extracted and not extracted[-1].strip():
                extracted.pop()
            if len(extracted) == len(reader.pages) and any(p.strip() for p in extracted):
                raw = extracted
        except (OSError, subprocess.SubprocessError, UnicodeError):
            logger.warning("Poppler extraction unavailable, using pypdf")
    for number, page in enumerate([] if raw else reader.pages, 1):
        try:
            raw.append(page.extract_text(extraction_mode="layout") or page.extract_text() or "")
        except Exception:
            logger.warning("Unable to extract page %d", number)
            raw.append("")

    pages = remove_repeated_lines(raw)
    cleaned = [clean_page_text(page) for page in pages]
    sparse = sum(len(page) < MIN_CHARS_PER_PAGE for page in cleaned)
    if sparse == len(pages):
        raise ValueError("No page contains enough extractable text")
    if sparse:
        logger.warning("%d of %d pages contain little text", sparse, len(pages))
    return {
        "text": "\n\n".join(filter(None, cleaned)),
        "spacing": [measure_spacing(page) for page in pages],
        "links": pdf_links(reader, data),
    }
