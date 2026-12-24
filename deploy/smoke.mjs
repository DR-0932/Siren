import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const origin = process.argv[2];
const credentials = {
  email: randomUUID() + "@example.test",
  password: randomUUID(),
};

// Exercise the actual HTTP routes without writing session tokens to the log.
async function accountRequest(action, body, expected) {
  const response = await fetch(origin + "/api/auth/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, expected);
  return response.json();
}

const created = await accountRequest("signup", credentials, 201);
await accountRequest("logout", { refreshToken: created.refreshToken }, 200);
const session = await accountRequest("signin", credentials, 200);
const profile = await fetch(origin + "/api/auth/me", {
  headers: { Authorization: "Bearer " + session.token },
});
assert.equal(profile.status, 200);
assert.equal((await profile.json()).user.email, credentials.email);
console.log("Container signup, logout, sign-in and profile checks passed.");
