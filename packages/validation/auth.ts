import { z } from "zod";

const credentials = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(8).max(256),
});

const registration = credentials.extend({
  name: z.string().trim().min(1).max(100).optional(),
});

const sessionInput = z.object({
  refreshToken: z.string().regex(/^[\w-]{43}$/),
});

const accessTokenClaims = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
});

// Normalize the email while preserving the password exactly as entered.
export function validateSignin(body: unknown) {
  return credentials.safeParse(body);
}

// Apply the same credentials policy and validate the optional display name.
export function validateSignup(body: unknown) {
  return registration.safeParse(body);
}

// Refresh and logout both accept the same opaque session token.
export function validateSession(body: unknown) {
  return sessionInput.safeParse(body);
}

// Check both identifiers after the API verifies the JWT signature.
export function validateAccessTokenClaims(payload: unknown) {
  return accessTokenClaims.safeParse(payload);
}

// Reject malformed draft handles before querying PostgreSQL UUID fields.
export function validateDraftId(value: unknown) {
  return z.uuid().safeParse(value);
}

const googleIdentity = z.object({
  sub: z.string().min(1).max(255),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  email_verified: z.literal(true),
  name: z.string().max(100).optional(),
});

// Accept only verified provider emails after checking the signed ID token.
export function validateGoogleIdentity(payload: unknown) {
  return googleIdentity.safeParse(payload);
}

// Require explicit consent before scheduling a reminder.
export function validateReminder(body: unknown) {
  return z.object({ enabled: z.boolean() }).safeParse(body);
}

export {
  validateRevision,
  validateTitle,
  validateRestore,
} from "./revision.ts";
