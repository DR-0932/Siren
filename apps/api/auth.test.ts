import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { Pool } from "pg";
import { createApp } from "./app.ts";

test("authentication lifecycle", async (t) => {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(
    connectionString,
    "Set TEST_DATABASE_URL to a test database with the repository schema",
  );
  const db = new Pool({ connectionString });
  const server = createApp(db, randomUUID()).listen(0, "127.0.0.1");
  const email = randomUUID() + "@example.com";
  t.after(async () => {
    server.close();
    try {
      await db.query("DELETE FROM users WHERE email=$1", [email]);
    } finally {
      await db.end();
    }
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port + "/api/auth/";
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
  const me = (token: string) => call("me", undefined, token);
  await t.test("rejects invalid input and unauthorized requests", async () => {
    assert.equal(
      (await call("signup", { email, password: "short" })).status,
      400,
    );
    assert.equal((await call("signin", credentials)).status, 401);
    assert.equal((await call("me")).status, 401);
    assert.equal((await me("invalid")).status, 401);
    assert.equal((await call("refresh", {})).status, 400);
  });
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
    async () => {
      const {
        rows: [row],
      } = await db.query(
        'SELECT "passwordHash","refreshToken" FROM users JOIN sessions ON users.id=sessions."userId" WHERE users.id=$1',
        [id],
      );
      assert.match(row.passwordHash, /^scrypt-v1:/);
      assert.notEqual(row.refreshToken, first.refreshToken);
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
    async () => {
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
  await t.test("suspension and session expiry block access", async () => {
    await db.query("UPDATE users SET status='SUSPENDED' WHERE id=$1", [id]);
    assert.equal((await me(first.token)).status, 401);
    assert.equal((await call("refresh", first)).status, 401);
    assert.equal((await call("signin", credentials)).status, 401);
    await db.query("UPDATE users SET status='ACTIVE' WHERE id=$1", [id]);
    await db.query('UPDATE sessions SET "expiresAt"=now() WHERE "userId"=$1', [
      id,
    ]);
    assert.equal((await me(first.token)).status, 401);
    assert.equal((await call("refresh", first)).status, 401);
  });
});
