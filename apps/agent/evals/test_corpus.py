"""Exercise real ranking and PDF generation without sending data to a model."""

from io import BytesIO
from unittest import TestCase

from pypdf import PdfReader

from evals.fixtures.resumes import cases
from resume_agent.orchestration.workflow import Request, evaluate, parse
from resume_agent.rendering.resume_pdf import build_document, render_pdf


# Render the same ranked source sections that feed the export step.
def export_case(case):
    request = Request(resume=case.resume, jd=case.job)
    result = evaluate({"request": request, **parse({"request": request})})
    document = build_document(result["sections"], result["suggested_order"], [])
    pdf, _ = render_pdf(document)
    pages = PdfReader(BytesIO(pdf)).pages
    text = " ".join(page.extract_text() for page in pages)
    return result["report"], " ".join(text.split())


class ResumeCorpus(TestCase):
    # Keep ten distinct examples out of prompt tuning.
    def test_dataset(self):
        dataset = list(cases())
        self.assertEqual(len({case.key for case in dataset}), 50)
        self.assertEqual(len({case.resume for case in dataset}), 50)
        self.assertEqual(sum(case.holdout for case in dataset), 10)

    # Report every failing case even when more than one profession regresses.
    def test_exported_facts(self):
        for case in cases():
            with self.subTest(case=case.key):
                report, text = export_case(case)
                self.assertIn(case.skill, report["matched"])
                self.assertIn(case.gap, report["missing"])
                self.assertNotIn(case.gap, text)
                self.assertNotIn("10 years", text)
                for fact in case.facts:
                    self.assertIn(fact, text)
