import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createPrismaClient } from "@repo/db";
import { createApp } from "./app.ts";

// Exercise real HTTP requests and Prisma queries against a disposable account.
test("authentication lifecycle", async function lifecycle(t) {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(
    connectionString,
    "Set TEST_DATABASE_URL to a test database with the repository schema",
  );
  const db = createPrismaClient(connectionString);
  const server = createApp(db, randomUUID()).listen(0, "127.0.0.1");
  const email = randomUUID() + "@example.com";

  // Remove the account and its sessions even when an assertion fails.
  t.after(async function cleanup() {
    server.close();
    try {
      await db.user.deleteMany({ where: { email } });
    } finally {
      await db.$disconnect();
    }
  });

  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port + "/api/auth/";

  // Send a JSON request to the isolated test server.
  function call(path: string, body?: unknown, token?: string) {
    return fetch(url + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  const credentials = { email, password: "test password!" };

  // Check access with the same bearer header a client would send.
  function me(token: string) {
    return call("me", undefined, token);
  }

  await t.test(
    "rejects invalid input and unauthorized requests",
    // Check the unauthenticated paths before the account exists.
    async function rejectInvalidRequests() {
      assert.equal(
        (await call("signup", { email, password: "short" })).status,
        400,
      );
      assert.equal((await call("signin", credentials)).status, 401);
      assert.equal((await call("me")).status, 401);
      assert.equal((await me("invalid")).status, 401);
      assert.equal((await call("refresh", {})).status, 400);
    },
  );

  const created = await call("signup", {
    ...credentials,
    email: " " + email.toUpperCase() + " ",
    name: "Test",
  });
  assert.equal(created.status, 201);
  const first = await created.json();
  const profile = await (await me(first.token)).json();
  assert.deepEqual(profile.user, {
    id: profile.user.id,
    email,
    name: "Test",
    role: "USER",
  });
  const id = profile.user.id;

  await t.test(
    "stores hashes and rejects duplicates and bad passwords",

    // Inspect stored credentials independently of the API response.
    async function checkCredentialStorage() {
      const user = await db.user.findUniqueOrThrow({
        where: { id },
        select: {
          passwordHash: true,
          sessions: { select: { refreshToken: true } },
        },
      });
      assert.ok(user.passwordHash);
      assert.match(user.passwordHash, /^scrypt-v1:/);
      assert.equal(user.sessions.length, 1);
      assert.notEqual(user.sessions[0].refreshToken, first.refreshToken);
      assert.equal((await call("signup", credentials)).status, 409);
      assert.equal(
        (await call("signin", { email, password: "wrong password" })).status,
        401,
      );
    },
  );

  const login = await call("signin", credentials);
  assert.equal(login.status, 200);
  const second = await login.json();
  assert.equal((await me(second.token)).status, 200);

  await t.test(
    "only one concurrent refresh succeeds and logout revokes that session",

    // Race the same token twice and keep the original signup session active.
    async function checkSessionIsolation() {
      const results = await Promise.all([
        call("refresh", second),
        call("refresh", second),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
      const rotated = await results.find((r) => r.ok)!.json();
      assert.notEqual(rotated.refreshToken, second.refreshToken);
      assert.equal((await me(rotated.token)).status, 200);
      assert.equal((await call("logout", rotated)).status, 200);
      assert.equal((await me(rotated.token)).status, 401);
      assert.equal((await call("refresh", rotated)).status, 401);
      assert.equal((await me(first.token)).status, 200);
    },
  );

  await t.test(
    "suspension and session expiry block access",
    // Test suspension and expiry separately against the same session.
    async function checkAccessRestrictions() {
      await db.user.update({ where: { id }, data: { status: "SUSPENDED" } });
      assert.equal((await me(first.token)).status, 401);
      assert.equal((await call("refresh", first)).status, 401);
      assert.equal((await call("signin", credentials)).status, 401);
      await db.user.update({ where: { id }, data: { status: "ACTIVE" } });
      await db.session.updateMany({
        where: { userId: id },
        data: { expiresAt: new Date(0) },
      });
      assert.equal((await me(first.token)).status, 401);
      assert.equal((await call("refresh", first)).status, 401);
    },
  );
});
