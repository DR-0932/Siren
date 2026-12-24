// Forward only explicitly supported endpoints and server-owned credentials.
export async function agent(
  path: string,
  key?: string,
  body?: Buffer | string,
  type?: string,
) {
  const secret = process.env.AGENT_SERVICE_KEY;
  if (!secret || secret.length < 32) throw new Error("Agent is not configured");
  const headers = new Headers({ "X-Agent-Service-Key": secret });
  if (key) headers.set("X-Draft-Key", key);
  if (type) headers.set("Content-Type", type);
  return fetch(
    new URL(path, process.env.AGENT_URL ?? "http://127.0.0.1:8000"),
    {
      headers,
      method: body ? "POST" : "GET",
      body: typeof body === "string" || !body ? body : new Uint8Array(body),
      redirect: "error",
      signal: AbortSignal.timeout(45000),
    },
  );
}
