from resume_agent.reporting.changes import changes
from resume_agent.deepseek import DeepSeekError

from resume_agent.scoring import score
from resume_agent.scoring.learning import persist, proposals, verify
from resume_agent.scoring.skills import extract, vocabulary


# Report evidence from the original candidate submission.
async def analyze(state):
    request, result = state["request"], state["result"]
    review = state["review"]
    candidate = result["text"] if request.resume else ""
    source = request.jd + "\n" + request.resume
    pairs = proposals(review.skills, source)
    added = []
    learning = "no_changes"
    if pairs:
        try:
            added = persist(await verify(pairs))
            learning = "updated" if added else "no_changes"
        except OSError as error:
            raise DeepSeekError("Cannot save verified skill vocabulary.", 500) from error
        except (ValueError, TypeError, KeyError, IndexError) as error:
            raise DeepSeekError("Invalid skill verification response from DeepSeek.") from error
    names = vocabulary()
    alignment = score(request.jd, candidate) if request.jd and candidate else None
    evidence = {}
    for line in candidate.splitlines():
        for skill in extract(line, names):
            evidence.setdefault(skill, []).append(line.strip())
    report = {
        "subject": "candidate" if candidate else "jd_draft",
        "summary": review.summary,
        "fit": review.fit.model_dump() if alignment and review.fit else None,
        "changes": changes(state.get("baseline", []), state["prior"]),
        "comparison": "previous version" if state.get("instruction") else (
            "original resume" if request.resume else "job description"),
        "judge_attempts": state["attempts"],
        "ai_evaluated": bool(review.sections),
        "sections": [item.model_dump() for item in review.sections],
        "recommendations": review.recommendations,
        "alignment": alignment,
        "skills": sorted(evidence),
        "evidence": evidence,
        "learning": learning,
        "added": added,
        "suggested_aliases": result.get("suggested_aliases", []),
        "scoring": "80% recognized JD skills, 20% explicit years. Missing criteria excluded.",
    }
    return {"result": {**result, "alignment": alignment, "report": report}}
