"use strict";
const $ = (selector) => document.querySelector(selector);
const sources = { resume: {}, jd: {} };
const labels = { resume: "Resume", jd: "Job description" };
const questions = [
  ["name", "Full name"],
  ["contact", "Contact details for your resume"],
  ["role", "What role are you looking for?"],
  ["skills", "Which skills or tools do you use?"],
  ["experience", "What work, internships or volunteering have you done?"],
  ["projects", "What have you built or achieved?"],
  ["education", "What have you studied? Include any certifications."],
];
let editing,
  answers = {},
  token = sessionStorage.getItem("draftKey");

// Build text nodes for user and model content, never inject their markup.
function el(tag, text, className) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}

// Keep each input independent so a JD and resume can use different formats.
function showSource(key) {
  const source = sources[key];
  const box = $("#" + key);
  const description = box.querySelector("p");
  const action = source.file || source.text ? "Remove " : "Upload ";
  box
    .querySelector(".pick")
    .setAttribute("aria-label", action + labels[key].toLowerCase());
  description.replaceChildren();
  if (source.file || source.text) {
    description.append(
      source.file?.name ||
        (source.answers ? "Questionnaire saved" : "Text saved"),
    );
    box.querySelector(".pick").textContent = "Remove";
    if (source.file) return;
    description.append(" · ");
  } else {
    description.append("PDF, DOCX, TXT or ");
    box.querySelector(".pick").innerHTML =
      '<svg class="icon"><use href="#up"/></svg>Upload';
  }
  const edit = el("button", source.text ? "Edit" : "paste text", "link");
  edit.type = "button";
  edit.setAttribute("aria-label", edit.textContent + " for " + labels[key]);
  edit.onclick = () => openEditor(source.answers ? "questions" : key);
  description.append(edit);
}

// Validate the upload locally before sending it to the document parser.
function chooseFile(key, file) {
  if (!file) return;
  const error = $("#builder .error");
  if (
    !/\.(pdf|docx|txt)$/i.test(file.name) ||
    file.size > 20 * 1024 * 1024 ||
    !file.size
  ) {
    error.textContent =
      "Choose a non-empty PDF, DOCX or TXT file up to 20 MiB.";
    return;
  }
  sources[key] = { file };
  error.textContent = "";
  showSource(key);
}

// Create keyboard-accessible upload controls with optional desktop drag and drop.
for (const key of Object.keys(labels)) {
  const box = el("div", "", "source");
  box.id = key;
  box.innerHTML =
    '<svg class="icon"><use href="#' +
    (key === "resume" ? "file" : "case") +
    '"/></svg><div><strong></strong><p></p></div><input type="file" hidden accept=".pdf,.docx,.txt"><button class="pick" type="button"></button>';
  box.querySelector("strong").textContent = labels[key];
  const input = box.querySelector("input");
  input.onchange = () => {
    chooseFile(key, input.files[0]);
    input.value = "";
  };
  box.querySelector(".pick").onclick = () => {
    if (!sources[key].file && !sources[key].text) return input.click();
    sources[key] = {};
    if (key === "resume") answers = {};
    showSource(key);
  };
  box.ondragover = (e) => {
    e.preventDefault();
    box.classList.add("drag");
  };
  box.ondragleave = () => box.classList.remove("drag");
  box.ondrop = (e) => {
    e.preventDefault();
    box.classList.remove("drag");
    chooseFile(key, e.dataTransfer.files[0]);
  };
  $("#sources").append(box);
  showSource(key);
}

// Questionnaire answers become ordinary resume sections, with empty fields omitted.
function openEditor(key) {
  editing = key;
  const questionnaire = key === "questions";
  $("#dialogTitle").textContent = questionnaire
    ? "Tell us about yourself"
    : labels[key];
  $("#editForm .error").textContent = "";
  $("#fields").replaceChildren();
  const items = questionnaire
    ? questions
    : [[key, "Paste your " + labels[key].toLowerCase()]];
  for (const [id, label] of items) {
    const wrapper = el("label", label);
    const input = el(
      questionnaire && ["name", "role", "contact"].includes(id)
        ? "input"
        : "textarea",
    );
    input.name = id;
    input.rows = questionnaire ? 3 : 10;
    input.maxLength = questionnaire ? 4000 : key === "resume" ? 50000 : 20000;
    input.value = (questionnaire ? answers[id] : sources[key].text) || "";
    wrapper.append(input);
    $("#fields").append(wrapper);
  }
  if (
    questionnaire &&
    (sources.resume.file || (sources.resume.text && !sources.resume.answers))
  ) {
    $("#fields").prepend(
      el("p", "Saving these answers replaces the current resume input."),
    );
  }
  $("#editor").showModal();
  $("#editor").scrollTop = 0;
}
$("#ask").onclick = () => openEditor("questions");
document
  .querySelectorAll(".close")
  .forEach(
    (button) => (button.onclick = () => button.closest("dialog").close()),
  );
$("#editForm").onsubmit = (e) => {
  e.preventDefault();
  const values = Object.fromEntries(
    [...new FormData(e.target)].map(([k, v]) => [k, v.trim()]),
  );
  const questionnaire = editing === "questions";
  const key = questionnaire ? "resume" : editing;
  let text = values[key];
  if (questionnaire) {
    if (
      !["skills", "experience", "projects", "education"].some((k) => values[k])
    ) {
      $("#editForm .error").textContent =
        "Add a skill, experience, project or education detail.";
      return;
    }
    answers = values;
    text = [
      values.name,
      values.contact,
      ...["role", "skills", "experience", "projects", "education"].map(
        (k) =>
          values[k] &&
          (k === "role" ? "Objective" : k[0].toUpperCase() + k.slice(1)) +
            "\n" +
            values[k],
      ),
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (!text) {
    $("#editForm .error").textContent = "Enter some text before saving.";
    return;
  }
  sources[key] = { text, answers: questionnaire };
  showSource(key);
  $("#builder .error").textContent = "";
  $("#editor").close();
};
$("#contacts").addEventListener(
  "invalid",
  () => {
    $("#updates").open = true;
  },
  true,
);
$("#consent").onchange = (e) => {
  $("#contacts").disabled = !e.target.checked;
};
$("select[name=channel]").onchange = (e) => {
  const phone = e.target.value === "whatsapp";
  $("#address span").textContent = phone
    ? "WhatsApp number with country code"
    : "Email address";
  $("#address input").type = phone ? "tel" : "email";
  $("#address input").value = "";
};

// Only the private job endpoints need the per-tab draft key.
async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(path === "/jobs" ? {} : { "X-Draft-Key": token }),
      ...options.headers,
    },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "Request failed. Please try again.",
    );
  }
  return response;
}

$("#builder").onsubmit = async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  const button = $("#builder .primary");
  const error = $("#builder .error");
  error.textContent = "";
  for (const [key, source] of Object.entries(sources)) {
    if (source.file)
      form.set(key === "resume" ? "file" : "jd_file", source.file);
    if (source.text) form.set(key, source.text);
  }
  if (!["jd", "resume", "file", "jd_file"].some((key) => form.has(key))) {
    error.textContent = "Add a resume, job description or questionnaire first.";
    return;
  }
  button.disabled = true;
  try {
    const job = await (
      await api("/jobs", { method: "POST", body: form })
    ).json();
    sessionStorage.setItem("draftKey", job.token);
    location.assign("/workspace");
  } catch (err) {
    error.textContent = err.message;
    button.disabled = false;
  }
};

// Reflow the exact structured PDF content to fit narrow phones.
function preview(doc) {
  const paper = $("#paper");
  paper.replaceChildren();
  doc.header.forEach((line, i) =>
    paper.append(
      i === 0 && doc.is_name ? el("h2", line) : el("p", line, "contact"),
    ),
  );
  for (const section of doc.sections) {
    if (section.title) paper.append(el("h3", section.title));
    for (const row of section.rows) {
      const line = el("p", "", row.kind);
      if (row.right) line.append(el("span", row.right));
      if (row.label) line.append(el("b", row.label + ": "));
      line.append(row.text);
      paper.append(line);
    }
  }
}

function busy(value) {
  $("#chat input").disabled = value;
  $("#chat button").disabled = value;
  $("#actions").hidden = value;
}

// Poll transitions from the real queue. Keep the previous draft visible while editing.
async function watch() {
  try {
    if (!token) throw new Error("Start a new resume from the builder.");
    const job = await (await api("/jobs/current")).json();
    if (["queued", "processing"].includes(job.status)) {
      $("#stage").textContent = job.stage;
      $("#note").textContent = job.stage + "…";
      setTimeout(watch, 1500);
      return;
    }
    if (!job.document) throw new Error(job.error);
    preview(job.document);
    showReview(job.review, job.version);
    $(".desk").hidden = $(".dock").hidden = false;
    $("#waiting").hidden = true;
    $("#version").textContent = "Resume  /  Version " + job.version;
    $("#note").textContent =
      job.error ||
      (job.note ? "Revision complete. See Changes for details." : "");
    $("#receipt pre").textContent = [
      job.execution.steps.join(" → "),
      ...job.execution.deepseek.map(
        (c) => c.purpose + " · " + c.model + " · " + c.id,
      ),
    ].join("\n");
    if (job.error || job.note)
      $("#messages").append(el("p", job.error || job.note));
    busy(false);
  } catch (error) {
    $(".dock").hidden = true;
    $("#waiting").hidden = true;
    $("#failed").hidden = false;
    $("#failed p").textContent = error.message;
  }
}

$("#chat").onsubmit = async (event) => {
  event.preventDefault();
  const input = $("#chat input");
  const message = input.value.trim();
  if (!message) return;
  input.blur();
  busy(true);
  try {
    await api("/jobs/revise", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    });
    $("#messages").append(el("p", "You: " + message));
    input.value = "";
    watch();
  } catch (error) {
    $("#note").textContent = error.message;
    busy(false);
  }
};
$("#history").onclick = () => {
  if (!$("#messages").children.length)
    $("#messages").append(el("p", "Your draft is ready for edits."));
  $("#log").showModal();
};
for (const [id, kind] of [
  ["download", "pdf"],
  ["report", "json"],
]) {
  $("#" + id).onclick = async () => {
    try {
      const blob = await (await api("/jobs/download/" + kind)).blob();
      const a = el("a");
      a.href = URL.createObjectURL(blob);
      a.download = "resume." + kind;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (error) {
      $("#note").textContent = error.message;
    }
  };
}
if (location.pathname === "/workspace") {
  $("#landing").hidden = true;
  $("#workspace").hidden = false;
  watch();
}
