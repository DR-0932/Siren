"""Verify preview offsets against real PDF row structures."""

from unittest import TestCase

from resume_agent.rendering.resume_pdf import build_document
from resume_agent.reporting.changes import inline_changes


# Create the same header and headings as the workspace preview.
def document(*lines):
    return build_document(
        [{"title": "Header", "lines": ["Alex"]}, {"title": "Skills", "lines": list(lines)}],
        [1],
        [],
    )


class PreviewChanges(TestCase):
    # Replacements keep the prior line and use the heading-adjusted offset.
    def test_replacement(self):
        self.assertEqual(
            inline_changes(document("Python"), document("SQL")),
            [{"start": 2, "end": 3, "previous": ["Python"]}],
        )

    # Include trailing deletions even though no new row occupies that position.
    def test_deletion(self):
        self.assertEqual(
            inline_changes(document("SQL", "SQL"), document("SQL")),
            [{"start": 3, "end": 3, "previous": ["SQL"]}],
        )

    # Only added rows are highlighted and unchanged versions have no toggle.
    def test_addition(self):
        original = document("SQL")
        self.assertEqual(inline_changes(original, original), [])
        self.assertEqual(
            inline_changes(original, document("SQL", "Python")),
            [{"start": 3, "end": 4, "previous": []}],
        )
