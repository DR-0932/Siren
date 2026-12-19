// Switch between the review and its evidence without changing the document.
function selectView(view) {
  const grid = $(".workspace-grid");
  grid.dataset.view = view;
  $("#review").hidden = view !== "review";
  $("#scores").hidden = view !== "scores";
  $("#changes").hidden = view !== "changes";
  for (const button of document.querySelectorAll(".switcher button")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }
  $(".review-body").scrollTop = 0;
  if (grid.getBoundingClientRect().top < 0) grid.scrollIntoView();
}

// Display the judge's qualitative verdict separately from keyword and tenure calculations.
function roleReview(data) {
  const card = el("section", "", "role-card");
  const match = data.alignment;
  if (!match) {
    card.append(
      el("h2", data.subject === "jd_draft" ? "Draft review" : "Resume review"),
      el(
        "p",
        data.subject === "jd_draft"
          ? "These scores review the draft. Supply a resume to assess your fit."
          : "Add a job description with your resume to see role fit and gaps.",
        "hint",
      ),
    );
    return card;
  }
  const heading = el("div", "", "row");
  const verdict = el("div");
  verdict.append(
    el("div", "Role fit", "eyebrow"),
    el("h2", data.fit?.verdict || "Insufficient evidence"),
  );
  heading.append(verdict);
  if (match.score != null) {
    const ring = el("div", "", "ring");
    ring.style.setProperty("--coverage", match.score + "%");
    ring.append(el("b", Math.round(match.score) + "%"));
    ring.setAttribute("aria-label", "JD alignment " + match.score + "%");
    const metric = el("div", "", "metric");
    metric.append(ring, el("span", "Alignment"));
    heading.append(metric);
  }
  card.append(heading);
  if (data.fit) card.append(el("p", data.fit.reason));
  const metrics = el("details", "", "metrics");
  const total = match.matched.length + match.missing.length;
  metrics.append(
    el(
      "summary",
      total
        ? match.matched.length + " of " + total + " listed skills matched"
        : "How alignment is scored",
    ),
  );
  if (match.matched.length)
    metrics.append(el("p", "Matched: " + match.matched.join(", ")));
  if (match.missing.length)
    metrics.append(
      el("p", "Not found in this draft: " + match.missing.join(", ")),
    );
  const exp = match.experience;
  if (exp.score != null) {
    metrics.append(
      el(
        "p",
        "Experience: " +
          exp.reported_years +
          " years listed, " +
          exp.required_years +
          " required. " +
          exp.score +
          "/100.",
      ),
    );
  } else if (exp.required_years) {
    metrics.append(
      el(
        "p",
        "The role asks for " +
          exp.required_years +
          " years. Your total could not be verified.",
      ),
    );
  }
  metrics.append(
    el(
      "p",
      "Alignment weights recognized skills at 80% and stated years at 20%. Missing criteria are excluded. Optional and required skills count equally here. The AI fit review prioritizes requirements.",
      "hint",
    ),
  );
  card.append(metrics);
  if (data.fit?.gaps.length) {
    const gaps = el("ul");
    for (const gap of data.fit.gaps) gaps.append(el("li", gap));
    card.append(el("h3", "Gaps to address"), gaps);
  }
  return card;
}

// Expand a score to reveal the evidence behind it and a concrete improvement.
function sectionReview(sections) {
  const card = el("section", "", "score-card");
  card.append(
    el("h3", "Section scores"),
    el("p", "Select a section to see what works and what to improve.", "hint"),
  );
  const ranked = [...sections].sort((a, b) => b.score - a.score);
  for (const item of ranked) {
    const entry = el("details", "", "finding");
    const summary = el("summary");
    const heading = el("div", "", "row");
    heading.append(el("b", item.section), el("span", item.score + " / 100"));
    const bar = el("div", "", "bar");
    const fill = el("div");
    fill.style.width = item.score + "%";
    bar.append(fill);
    summary.append(heading, bar);
    entry.append(
      summary,
      el("b", "What works"),
      el("p", item.strength),
      el("b", "What to improve"),
      el("p", item.improvement),
    );
    card.append(entry);
  }
  return card;
}

// Show actual before/after lines, including deletions, independently of AI explanations.
function changeReview(data, version) {
  const card = $("#changes");
  const title =
    version > 1
      ? "Since version " + (version - 1)
      : data.subject === "jd_draft"
        ? "Draft created"
        : "Compared with your input";
  card.replaceChildren(el("h2", title));
  $("#changeCount").textContent = String(data.changes.length);
  if (!data.changes.length) {
    card.append(
      el(
        "p",
        "No text or section order changed. Layout and styling may differ.",
      ),
    );
    return;
  }
  card.append(
    el(
      "p",
      "Text and order only. Expand a change to compare the lines.",
      "hint",
    ),
  );
  for (const change of data.changes) {
    const entry = el("details", "", "diff");
    const heading = el("summary");
    heading.append(el("span", change.kind), el("b", change.title));
    entry.append(heading);
    for (const [label, lines] of [
      ["Before", change.before],
      ["After", change.after],
    ]) {
      if (!lines.length) continue;
      entry.append(el("div", label, "eyebrow"));
      for (const line of lines)
        entry.append(el("p", line, label.toLowerCase()));
    }
    card.append(entry);
  }
}

// Refresh every view together when the new version finishes.
function showReview(data, version) {
  const review = $("#review");
  const summary = el("section", "", "overview");
  summary.append(el("h3", "At a glance"), el("p", data.summary));
  const link = el(
    "button",
    data.changes.length ? "See what changed →" : "Check for changes →",
    "link",
  );
  link.onclick = () => selectView("changes");
  summary.append(link);
  review.replaceChildren(roleReview(data), summary);
  $("#scores").replaceChildren(sectionReview(data.sections));
  const ranked = [...data.sections].sort((a, b) => b.score - a.score);
  if (ranked.length > 1 && ranked[0].score !== ranked.at(-1).score) {
    for (const [label, item] of [
      ["Strongest", ranked[0]],
      ["Focus on", ranked.at(-1)],
    ]) {
      const row = el("p", "", "row key-score");
      row.append(
        el("span", label + ": " + item.section),
        el("b", item.score + "/100"),
      );
      summary.insertBefore(row, link);
    }
  }
  if (data.recommendations.length) {
    const next = el("section");
    const list = el("ol");
    for (const suggestion of data.recommendations)
      list.append(el("li", suggestion));
    next.append(el("h3", "Next steps"), list);
    review.append(next);
  }
  changeReview(data, version);
  for (const button of document.querySelectorAll(".switcher button")) {
    button.onclick = () => selectView(button.dataset.view);
  }
  const wide = window.matchMedia("(min-width:1020px)");
  wide.onchange = () => {
    if (wide.matches && $(".workspace-grid").dataset.view === "resume")
      selectView("review");
  };
  selectView(version > 1 ? "changes" : "review");
  window.scrollTo(0, 0);
}
