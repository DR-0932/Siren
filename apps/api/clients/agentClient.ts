// Share the transport between the JSON draft and PDF download.
async function requestAgent(
  path: "/generate" | "/generate/pdf" | "/generate/report" | "/generate/bundle",
  input: { resume?: string; jd?: string },
  signal = AbortSignal.timeout(210000),
) {
  const url = process.env.AGENT_URL ?? "http://127.0.0.1:8000";
  const response = await fetch(new URL(path, url), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Agent-Service-Key": process.env.AGENT_SERVICE_KEY ?? "",
    },
    body: JSON.stringify(input),
    signal,
  });
  if (!response.ok) throw new Error(`Resume agent returned ${response.status}`);
  return response;
}

// Return structured candidate data and alignment scores.
export async function generateResume(
  input: { resume?: string; jd?: string },
  signal?: AbortSignal,
) {
  return (await requestAgent("/generate", input, signal)).json();
}

// Preserve binary response headers and stream the PDF to the caller.
export function generateResumePdf(
  input: { resume?: string; jd?: string },
  signal?: AbortSignal,
) {
  return requestAgent("/generate/pdf", input, signal);
}

// Download a single report or a PDF and report from the same agent run.
export function generateResumeReport(
  input: { resume?: string; jd?: string },
  includePdf = false,
  signal?: AbortSignal,
) {
  return requestAgent(
    includePdf ? "/generate/bundle" : "/generate/report",
    input,
    signal,
  );
}
