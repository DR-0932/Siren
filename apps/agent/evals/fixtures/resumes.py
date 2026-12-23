"""Synthetic role examples. Reserve the final two roles for release evaluation."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Case:
    key: str
    resume: str
    job: str
    facts: tuple[str, ...]
    skill: str
    gap: str
    holdout: bool


# Each role has five concrete outcomes from internship through team leadership.
ROLES = {
    "developer": (
        "Python",
        "AWS",
        (
            "Fixed 4 bugs",
            "Built 3 APIs",
            "Migrated 8 services",
            "Reduced latency by 22%",
            "Led 6 engineers",
        ),
    ),
    "designer": (
        "Figma",
        "React",
        (
            "Drew 8 icons",
            "Tested 4 prototypes",
            "Designed 12 screens",
            "Reviewed 5 flows",
            "Led 3 designers",
        ),
    ),
    "analyst": (
        "SQL",
        "Tableau",
        (
            "Cleaned 9 datasets",
            "Wrote 30 queries",
            "Tracked 5 metrics",
            "Audited 4 reports",
            "Led 2 analysts",
        ),
    ),
    "accountant": (
        "Excel",
        "Power BI",
        (
            "Filed 50 invoices",
            "Balanced 4 accounts",
            "Closed 3 ledgers",
            "Audited 9 sites",
            "Managed 5 budgets",
        ),
    ),
    "scientist": (
        "Pandas",
        "TensorFlow",
        (
            "Labeled 300 samples",
            "Tested 2 models",
            "Published 3 papers",
            "Ran 40 trials",
            "Led 7 researchers",
        ),
    ),
    "administrator": (
        "Linux",
        "Terraform",
        (
            "Imaged 8 laptops",
            "Resolved 20 tickets",
            "Maintained 16 servers",
            "Migrated 2 clusters",
            "Led 4 operators",
        ),
    ),
    "tester": (
        "Java",
        "Docker",
        (
            "Filed 9 defects",
            "Tested 20 screens",
            "Automated 80 tests",
            "Cut run time by 13%",
            "Coached 5 testers",
        ),
    ),
    "marketer": (
        "Tableau",
        "SQL",
        (
            "Edited 3 posts",
            "Ran 5 campaigns",
            "Mapped 9 segments",
            "Grew signups by 11%",
            "Managed 3 brands",
        ),
    ),
    "architect": (
        "Azure",
        "Kubernetes",
        (
            "Mapped 4 networks",
            "Documented 6 systems",
            "Designed 2 platforms",
            "Reviewed 10 designs",
            "Led 3 migrations",
        ),
    ),
    "planner": (
        "Power BI",
        "Python",
        (
            "Counted 50 items",
            "Tracked 4 shipments",
            "Forecast 6 product lines",
            "Reduced waste by 17%",
            "Managed 8 depots",
        ),
    ),
}

LEVELS = (
    ("Intern", "2025", "Experience", "Skills"),
    ("Junior", "2024 - 2025", "Experience:", "Technical Skills"),
    ("Mid-level", "2022 - 2025", "## Work Experience", "## Skills"),
    ("Senior", "2018 - 2025", "Professional Experience", "Skills:"),
    ("Lead", "2014 - 2025", "Work History", "**Skills**"),
)


# Vary headings, tenure and matching requirements independently of the desired role.
def cases():
    for role, (skill, gap, outcomes) in ROLES.items():
        for level, outcome in zip(LEVELS, outcomes, strict=True):
            seniority, dates, heading, skills = level
            key = f"{role}-{seniority.lower()}"
            name = "Alex Example"
            position = f"{seniority} {role}"
            resume = "\n".join([name, heading, position, dates, outcome, skills, skill])
            job = f"Seeking a {role} with 10 years of experience in {skill} and {gap}."
            yield Case(
                key,
                resume,
                job,
                (name, position, dates, outcome, skill),
                skill,
                gap,
                role in {"architect", "planner"},
            )
