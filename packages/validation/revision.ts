import { z } from "zod";

const revision = z.strictObject({
  message: z.string().trim().min(1).max(1500),
});

// Only the API may supply the private state used to resume an expired job.
export function validateRevision(body: unknown) {
  return revision.safeParse(body);
}

const title = z.strictObject({ title: z.string().trim().min(1).max(100) });
const restoration = z.strictObject({
  versionId: z.uuid(),
  currentVersion: z.number().int().positive(),
});

// Normalize a user-facing library title without changing resume contents.
export function validateTitle(body: unknown) {
  return title.safeParse(body);
}

// Reject stale restore requests after another tab publishes a new draft.
export function validateRestore(body: unknown) {
  return restoration.safeParse(body);
}
