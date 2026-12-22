from .experience import compare_experience
from .skills import extract, vocabulary


# Combine available evidence only. Missing criteria are not treated as zero.
def score(jd: str, resume: str) -> dict:
    names = vocabulary()
    requested = extract(jd, names)
    matched = requested & extract(resume, names)
    skills = round(100 * len(matched) / len(requested), 1) if requested else None
    experience = compare_experience(jd, resume)
    duration = experience["score"]
    overall = skills if skills is not None else duration
    if skills is not None and duration is not None:
        overall = round(0.8 * skills + 0.2 * duration, 1)
    return {
        "score": overall,
        "skill_score": skills,
        "matched": sorted(matched),
        "missing": sorted(requested - matched),
        "experience": experience,
    }
