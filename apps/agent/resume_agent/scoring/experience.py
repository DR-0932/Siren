import re

YEARS = re.compile(
    r"(?<![\d.])(\d{1,2}(?:\.\d+)?)\s*"
    r"(?:(?:[-–—]|to)\s*\d{1,2})?\s*\+?\s*(?:years?|yrs?)\b",
    re.I,
)


# Take a single explicit duration or range minimum. Ambiguous durations stay unscored.
def years(text):
    values = {float(m[1]) for m in YEARS.finditer(text)}
    return values.pop() if len(values) == 1 else None


# Award full credit at the minimum and scale down proportionally below it.
def compare_experience(jd, resume):
    required, reported = years(jd), years(resume)
    known = bool(required) and reported is not None
    return {
        "required_years": required,
        "reported_years": reported,
        "difference_years": round(reported - required, 2) if known else None,
        "score": round(100 * min(reported / required, 1), 1) if known else None,
    }
