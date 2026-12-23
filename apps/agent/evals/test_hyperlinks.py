"""Offline integration tests for upload, checkpoint, preview and PDF link targets."""

from io import BytesIO
from unittest import TestCase
from unittest.mock import patch

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.opc.constants import RELATIONSHIP_TYPE
from pypdf import PdfReader
from weasyprint import HTML

from resume_agent.orchestration.workflow import Request, parse
from resume_agent.parsing.docx_parser import parse_docx
from resume_agent.parsing.pdf_parser import load_pdf
from resume_agent.rendering.resume_pdf import build_document, render_pdf


# Use Word's relationship format, with no literal URL visible in the paragraph.
def word_link(paragraph, label, destination):
    identifier = paragraph.part.relate_to(
        destination, RELATIONSHIP_TYPE.HYPERLINK, is_external=True
    )
    link = OxmlElement("w:hyperlink")
    link.set(qn("r:id"), identifier)
    run = OxmlElement("w:r")
    text = OxmlElement("w:t")
    text.text = label
    run.append(text)
    link.append(run)
    paragraph._p.append(link)


# Exercise the serialized request that survives a worker restart.
def preview(upload, reverse=False):
    request = Request(resume=upload["text"], links=upload["links"])
    restored = Request.model_validate_json(request.model_dump_json())
    sections = parse({"request": restored})["sections"]
    if reverse:
        sections[1]["lines"].reverse()
    return build_document(sections, range(1, len(sections)), [], restored.links)


# Inspect actual clickable annotations, not just strings found in PDF bytes.
def destinations(document):
    data, _ = render_pdf(document)
    return {
        ref.get_object()["/A"]["/URI"]
        for page in PdfReader(BytesIO(data)).pages
        for ref in page.get("/Annots", [])
    }


class ProjectLinks(TestCase):
    # Two identically named live demos must follow their respective projects.
    def test_pdf_reordered_projects(self):
        data = HTML(
            string="""
          <p>Alex Example</p><p>Projects</p>
          <p>Alpha | <a href="https://alpha.example/app?a=1&amp;b=2">Live Demo</a>
          | <a href="https://example.org/alpha#readme">GitHub</a></p>
          <p>Beta | <a href="https://beta.example/app">Live Demo</a></p>
        """
        ).write_pdf()
        doc = preview(load_pdf(data), reverse=True)
        rows = doc["sections"][0]["rows"]
        self.assertEqual(rows[0]["runs"]["text"][1]["url"], "https://beta.example/app")
        self.assertEqual(rows[1]["runs"]["text"][1]["url"], "https://alpha.example/app?a=1&b=2")
        self.assertEqual(
            destinations(doc),
            {
                "https://alpha.example/app?a=1&b=2",
                "https://beta.example/app",
                "https://example.org/alpha#readme",
            },
        )

    # Keep valid paragraph and table targets while dropping executable actions.
    def test_word_projects(self):
        doc = Document()
        doc.add_paragraph("Alex Example")
        doc.add_paragraph("Projects")
        word_link(doc.add_paragraph("Planner | "), "Demo", "https://example.org/demo")
        cell = doc.add_table(rows=1, cols=1).cell(0, 0)
        word_link(cell.paragraphs[0], "Source code", "https://example.org/code")
        word_link(doc.add_paragraph(), "Unsafe", "javascript:alert(1)")
        data = BytesIO()
        doc.save(data)
        result = preview(parse_docx(data.getvalue(), "example.docx"))
        self.assertEqual(
            destinations(result), {"https://example.org/demo", "https://example.org/code"}
        )
        self.assertEqual(result["sections"][0]["rows"][1]["runs"]["text"][0]["text"], "Source code")

    # Preserve older Word field-code links alongside ordinary hyperlinks.
    def test_word_field(self):
        doc = Document()
        doc.add_paragraph("Alex Example")
        doc.add_paragraph("Projects")
        paragraph = doc.add_paragraph("Dashboard | ")
        for kind in ("begin", "separate", "end"):
            marker = OxmlElement("w:fldChar")
            marker.set(qn("w:fldCharType"), kind)
            paragraph.add_run()._r.append(marker)
            if kind == "begin":
                field = OxmlElement("w:instrText")
                field.text = ' HYPERLINK "https://example.org/dashboard" '
                paragraph.add_run()._r.append(field)
            elif kind == "separate":
                paragraph.add_run("Live demo")
        data = BytesIO()
        doc.save(data)
        result = preview(parse_docx(data.getvalue(), "example.docx"))
        self.assertEqual(destinations(result), {"https://example.org/dashboard"})

    # Without word coordinates, keep a visible target instead of inventing a match.
    def test_without_poppler(self):
        data = HTML(
            string='<p>Alex Example</p><p>Projects</p><p>Calculator <a href="https://example.org/app">Demo</a></p>'
        ).write_pdf()
        with patch("subprocess.run", side_effect=FileNotFoundError):
            upload = load_pdf(data)
        self.assertEqual(destinations(preview(upload)), {"https://example.org/app"})

    # Literal links in contacts, right columns and body keep balanced punctuation.
    def test_plain_text(self):
        doc = preview(
            {
                "text": "Alex Example\nalex@example.org\nProjects\nApp\thttps://example.org/app\nSee (https://example.org/a_(b)).",
                "links": [],
            }
        )
        self.assertEqual(
            destinations(doc),
            {"mailto:alex@example.org", "https://example.org/app", "https://example.org/a_(b)"},
        )
