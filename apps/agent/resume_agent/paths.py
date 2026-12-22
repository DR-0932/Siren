"""Local state lives outside the importable application package."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VOCABULARY_DIR = ROOT / "data" / "vocabulary"
