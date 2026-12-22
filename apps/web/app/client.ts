type Session = { token: string; refreshToken: string };
let refreshing: Promise<void> | undefined;
let googleExchange: Promise<void> | undefined;

// Store credentials only for the lifetime of this tab.
export function saveSession(data: Session) {
  sessionStorage.setItem("access", data.token);
  sessionStorage.setItem("refresh", data.refreshToken);
}

// Surface the API's safe validation messages without rendering proxy errors.
export async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(path, options);
  if (!response.ok) throw await apiError(response);
  return response.json();
}

// Fall back to a readable message when the upstream did not send JSON.
async function apiError(response: Response) {
  const error = await response.json().catch(() => null);
  return new Error(
    error?.detail || error?.message || "Request failed. Please try again.",
  );
}

// Build a JSON request for account and revision actions.
export function json(body: unknown, method = "POST"): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

// Redeem the one-time Google cookie only once across development remounts.
export async function initializeSession() {
  if (new URLSearchParams(location.search).get("signin") === "google") {
    googleExchange ??= request<Session>("/api/auth/google/session", {
      method: "POST",
    }).then(saveSession);
    try {
      await googleExchange;
    } finally {
      history.replaceState(null, "", "/");
    }
  }
  return Boolean(sessionStorage.getItem("access"));
}

// Retry once after a shared token rotation so concurrent requests cannot replay refresh tokens.
export async function authorized(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<Response> {
  const token = sessionStorage.getItem("access");
  if (!token) throw new Error("Please sign in first.");
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + token);
  if (path.startsWith("/jobs/") && path !== "/jobs/library") {
    const key = sessionStorage.getItem("draftKey");
    if (!key) throw new Error("Open a saved resume or start a new draft.");
    headers.set("X-Draft-Key", key);
  }
  const response = await fetch(path, { ...options, headers });
  if (response.status === 401 && retry) {
    if (token === sessionStorage.getItem("access")) {
      refreshing ??= request<Session>(
        "/api/auth/refresh",
        json({ refreshToken: sessionStorage.getItem("refresh") }),
      )
        .then(saveSession)
        .finally(() => {
          refreshing = undefined;
        });
      await refreshing;
    }
    return authorized(path, options, false);
  }
  if (!response.ok) throw await apiError(response);
  return response;
}

// Read a typed response from a protected endpoint.
export async function read<T>(path: string, options?: RequestInit): Promise<T> {
  return (await authorized(path, options)).json();
}

// Navigate only after saving the opaque handle for this tab.
export function openDraft(id: string) {
  sessionStorage.setItem("draftKey", id);
  // Reload even when switching between drafts on the same route.
  location.href = new URL("/workspace", location.origin).href;
}

// Keep unknown errors out of customer-facing copy.
export function message(error: unknown) {
  return error instanceof Error ? error.message : "Please try again.";
}
