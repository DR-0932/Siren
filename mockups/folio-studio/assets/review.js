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

// Present each metric directly, with no expandable explanation.
function fact(title, value) {
  const block = el("section");
  block.append(el("h3", title), el("p", value));
  return block;
}

// Only compare a candidate with a role when both inputs exist.
function roleReview(data) {
  const match = data.alignment;
  if (!match) {
    if (data.subject === "jd_draft")
      return [
        fact("Document", "Job description draft"),
        sectionReview(data.sections),
      ];
    return [
      fact("Skills", data.skills.join(", ") || "None detected"),
      sectionReview(data.sections),
    ];
  }
  const blocks = [];
  if (data.fit) blocks.push(fact("Role fit", data.fit.verdict));
  if (match.score != null) blocks.push(fact("Alignment", match.score + "%"));
  const recognized = match.missing.length + match.matched.length;
  blocks.push(
    fact(
      "Missing skills",
      match.missing.join(", ") ||
        (recognized ? "None" : "No JD skills detected"),
    ),
    fact("Matched skills", match.matched.join(", ") || "None"),
  );
  const exp = match.experience;
  if (exp.required_years != null) {
    const listed =
      exp.reported_years == null
        ? "Not specified"
        : exp.reported_years + " years listed";
    blocks.push(
      fact(
        "Experience",
        listed + " · " + exp.required_years + " years required",
      ),
    );
  }
  if (data.fit?.gaps.length)
    blocks.push(fact("Other gaps", data.fit.gaps.join(" · ")));
  return blocks;
}

// Rank sections by score and show their values without additional prompts.
function sectionReview(sections) {
  const card = el("section", "", "score-card");
  card.append(el("h3", "Section scores"));
  for (const item of [...sections].sort((a, b) => b.score - a.score)) {
    const entry = el("div", "", "finding");
    const heading = el("div", "", "row");
    heading.append(el("b", item.section), el("span", item.score + " / 100"));
    const bar = el("div", "", "bar");
    const fill = el("div");
    fill.style.width = item.score + "%";
    bar.append(fill);
    entry.append(heading, bar);
    card.append(entry);
  }
  return card;
}

// Render the server's comparison as paired rows using text nodes only.
function changeReview(data, version) {
  const card = $("#changes");
  const title =
    version > 1
      ? "Version " + (version - 1) + " → " + version
      : data.subject === "jd_draft"
        ? "Draft created"
        : "Original → Draft";
  card.replaceChildren(el("h3", title));
  $("#changeCount").textContent = String(data.changes.length);
  if (!data.changes.length) card.append(el("p", "No text or order changes."));
  for (const change of data.changes) {
    const entry = el("section", "", "diff");
    entry.append(el("b", change.title), el("span", change.kind, "kind"));
    for (const side of ["before", "after"]) {
      if (!change[side].length) continue;
      const row = el("div", "", side);
      row.append(el("strong", side === "before" ? "− Before" : "+ After"));
      if (change.spans) {
        const line = el("div");
        for (const part of change.spans[side]) {
          const tag = side === "before" ? "del" : "ins";
          line.append(el(part.changed ? tag : "span", part.text));
        }
        row.append(line);
      } else {
        for (const text of change[side]) row.append(el("div", text));
      }
      entry.append(row);
    }
    card.append(entry);
  }
}

// Refresh all tabs from the same completed draft.
function showReview(data, version) {
  $("#review").replaceChildren(...roleReview(data));
  $("#scores").replaceChildren(sectionReview(data.sections));
  changeReview(data, version);
  for (const button of document.querySelectorAll(".switcher button")) {
    button.onclick = () => selectView(button.dataset.view);
  }
  const wide = window.matchMedia("(min-width:1020px)");

  // Restore the review when the wider layout can show both panes.
  wide.onchange = function restoreReview() {
    if (wide.matches && $(".workspace-grid").dataset.view === "resume")
      selectView("review");
  };
  selectView(version > 1 ? "changes" : "review");
  window.scrollTo(0, 0);
}
