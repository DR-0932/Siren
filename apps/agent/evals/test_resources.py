from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase

from resume_agent.reporting.analysis_report import analyze, learning_topics
from resume_agent.scoring.skills import vocabulary


class ResourceTests(IsolatedAsyncioTestCase):
    # Tailoring can remove a source skill or introduce a JD term.
    async def test_source_and_draft_are_distinct(self):
        result = await analyze({
            "request": SimpleNamespace(resume="React.js ReactJS Python Git React Native",
                                       jd="React Python Docker Amazon Web Services"),
            "result": {"text": "Docker Python"},
            "review": SimpleNamespace(skills=[], fit=None, sections=[]),
            "prior": [], "attempts": 1,
        })
        report = result["result"]["report"]
        self.assertEqual(report["resources"], {
            "missing": ["AWS", "Docker"], "matched": ["Python", "React"],
            "additional": ["Git", "React Native"],
        })
        self.assertEqual(report["alignment"]["missing"], ["AWS", "React"])

    # A single source cannot establish a qualification gap.
    def test_single_inputs(self):
        names = vocabulary()
        job = SimpleNamespace(jd="React Native", resume="")
        self.assertEqual(learning_topics(job, names), {"topics": ["React Native"]})
        resume = SimpleNamespace(jd="", resume="AWS AWS")
        self.assertEqual(learning_topics(resume, names),
                         {"additional": ["AWS"], "matched": [], "missing": []})
