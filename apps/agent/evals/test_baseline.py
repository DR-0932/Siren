"""Offline regression cases using synthetic candidate data and no provider calls."""

from io import BytesIO
from unittest import TestCase

from pypdf import PdfReader

from resume_agent.deepseek import DeepSeekError
from resume_agent.orchestration.revision import Edit, apply_edit
from resume_agent.orchestration.workflow import Request, evaluate, parse, route
from resume_agent.rendering.resume_pdf import build_document, render_pdf


class ResumeBaseline(TestCase):
    # Keep a required skill absent so we can detect accidental keyword insertion.
    def setUp(self):
        request = Request(
            resume="Alex Example\n## Skills\nPython\nExperience:\nBuilt 3 services",
            jd="Python and AWS",
        )
        self.state = {"request": request, **parse({"request": request})}

    # Heading normalization must leave candidate facts in the correct sections.
    def test_parse(self):
        self.assertEqual(
            self.state["sections"],
            [
                {"title": "Header", "lines": ["Alex Example"]},
                {"title": "Skills", "lines": ["Python"]},
                {"title": "Experience", "lines": ["Built 3 services"]},
            ],
        )

    # Report the gap without turning the requirement into a candidate qualification.
    def test_skill_gap(self):
        result = evaluate(self.state)
        self.assertEqual(result["report"]["matched"], ["Python"])
        self.assertEqual(result["report"]["missing"], ["AWS"])
        self.assertEqual(result["report"]["skill_score"], 50)
        self.assertNotIn("AWS", str(result["sections"]))

    # A requested edit must preserve all untouched sections.
    def test_revision(self):
        prior = self.state["sections"]
        edit = Edit(replacements=[{"index": 2, "lines": ["Created 3 services"]}])
        revised = apply_edit(prior, edit)
        self.assertEqual(revised[:2], prior[:2])
        self.assertEqual(revised[2]["lines"], ["Created 3 services"])

    # An incomplete ordering would silently drop candidate experience.
    def test_reject_dropped_section(self):
        with self.assertRaises(ValueError):
            apply_edit(self.state["sections"], Edit(replacements=[], order=[0, 1]))

    # A second failed review must stop the loop before export.
    def test_review_limit(self):
        self.assertEqual(route({"feedback": "invalid", "attempts": 1}), "propose")
        with self.assertRaises(DeepSeekError):
            route({"feedback": "invalid", "attempts": 2})

    # Verify the text a reader can extract from the exported document.
    def test_pdf(self):
        result = evaluate(self.state)
        document = build_document(result["sections"], result["suggested_order"], [])
        pdf, _ = render_pdf(document)
        reader = PdfReader(BytesIO(pdf))
        text = " ".join(page.extract_text() for page in reader.pages)
        for fact in ("Alex Example", "Python", "Built 3 services"):
            self.assertIn(fact, text)
        self.assertNotIn("AWS", text)
