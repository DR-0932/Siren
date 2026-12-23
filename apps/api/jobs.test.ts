import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { createPrismaClient } from "@repo/db";
import { createApp } from "./app.ts";
import { collectDrafts } from "./routes/jobs.ts";

// Bind test servers to ephemeral loopback ports.
async function endpoint(server: Server) {
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return "http://127.0.0.1:" + address.port;
}

// Simulate a private generator with unmistakable secret data in every artifact.
test("owner access, persistence and tier quotas", async function paidAccess(t) {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(connectionString);
  const db = createPrismaClient(connectionString);
  const serviceKey = (process.env.AGENT_SERVICE_KEY = randomUUID());
  const privateKey = randomUUID();
  const secret = "PRIVATE-RESUME-" + randomUUID();
  let submissions = 0;
  let fail = false;
  const agent = createServer((req, res) => {
    assert.equal(req.headers["x-agent-service-key"], serviceKey);
    if (req.url === "/jobs") {
      submissions++;
      if (fail) return res.writeHead(422).end();
      return res.end(
        JSON.stringify({
          token: submissions === 1 ? privateKey : randomUUID(),
        }),
      );
    }
    if (req.url === "/jobs/current")
      return res.end(
        JSON.stringify({
          status: "ready",
          document: { text: secret },
          inlineChanges: [secret],
          review: { secret },
        }),
      );
    res.end(secret);
  }).listen(0, "127.0.0.1");
  process.env.AGENT_URL = await endpoint(agent);
  const server = createApp(db, randomUUID()).listen(0, "127.0.0.1");
  const url = await endpoint(server);
  const emails = [randomUUID() + "@example.org", randomUUID() + "@example.org"];
  t.after(async () => {
    server.close();
    agent.close();
    await db.user.deleteMany({ where: { email: { in: emails } } });
    await db.$disconnect();
  });
  // Untrusted plan fields must have no effect during registration.
  async function signup(email: string) {
    const response = await fetch(url + "/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        name: "Alex",
        password: "correct horse",
        tier: "TIER_3",
      }),
    });
    assert.equal(response.status, 201);
    return (await response.json()).token;
  }
  const owner = await signup(emails[0]);
  const stranger = await signup(emails[1]);
  const user = await db.user.findUniqueOrThrow({ where: { email: emails[0] } });
  assert.equal(user.tier, "FREE");
  // Assign a client key to each distinct upload.
  function submit(key = randomUUID()) {
    const body = new FormData();
    body.set("resume", "Example");
    return fetch(url + "/jobs", {
      method: "POST",
      body,
      headers: { Authorization: "Bearer " + owner, "Idempotency-Key": key },
    });
  }
  // Use the same session to exercise live role changes.
  function metrics() {
    return fetch(url + "/api/admin/metrics", {
      headers: { Authorization: "Bearer " + stranger },
    });
  }
  assert.equal((await fetch(url + "/api/admin/metrics")).status, 401);
  assert.equal((await metrics()).status, 403);
  await db.user.update({
    where: { email: emails[1] },
    data: { role: "ADMIN" },
  });
  const baseline = await (await metrics()).json();
  const key = randomUUID();
  const first = await submit(key);
  assert.equal(first.status, 202);
  const { token } = await first.json();
  assert.notEqual(token, privateKey);
  assert.equal((await (await submit(key)).json()).token, token);
  assert.equal(submissions, 1);
  assert.equal((await submit()).status, 402);
  // Exercise each content surface with the same public handle.
  function access(path: string, bearer = owner) {
    return fetch(url + "/jobs/" + path, {
      method: path === "revise" ? "POST" : "GET",
      headers: { "X-Draft-Key": token, Authorization: "Bearer " + bearer },
    });
  }
  await collectDrafts(db);
  assert.equal((await access("current", "invalid")).status, 401);
  const locked = await access("current");
  assert.match(locked.headers.get("cache-control") ?? "", /no-store/);
  assert.deepEqual(await locked.json(), {
    name: "Alex",
    status: "locked",
    price: process.env.STARTER_INR ?? "14.99",
    checkout: process.env.CHECKOUT_URL ?? null,
  });
  for (const path of ["download/pdf", "download/json", "revise"]) {
    assert.equal((await access(path)).status, 402);
  }
  for (const path of ["current", "download/pdf", "download/json", "revise"]) {
    assert.equal((await access(path, stranger)).status, 404);
  }
  assert.deepEqual(await (await access("library", stranger)).json(), []);
  const response = await metrics();
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  const report = await response.json();
  assert.equal(report.jobs.generated, baseline.jobs.generated + 1);
  assert.equal(report.jobs.unclaimed, baseline.jobs.unclaimed + 1);
  assert.equal(report.daily.length, 30);
  assert.ok(!JSON.stringify(report).includes(secret));
  for (const [tier, limit] of [
    ["TIER_1", 3],
    ["TIER_2", 10],
    ["TIER_3", 50],
  ] as const) {
    await db.user.update({ where: { id: user.id }, data: { tier } });
    assert.equal((await (await metrics()).json()).paid, baseline.paid + 1);
    const used = await db.resume.count({
      where: { userId: user.id, status: { not: "FAILED" } },
    });
    const needed = limit - used - 1;
    if (needed > 0)
      await db.resume.createMany({
        data: Array.from({ length: needed }, () => ({
          userId: user.id,
          title: "Fixture",
          status: "DONE" as const,
          input: {},
        })),
      });
    fail = true;
    assert.equal((await submit()).status, 422);
    fail = false;
    const attempts = await Promise.all([submit(), submit()]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), [202, 402]);
  }
  // A tester can submit more drafts after all 50 ordinary slots are used.
  await db.user.update({ where: { id: user.id }, data: { tier: "TESTER" } });
  assert.equal((await submit()).status, 202);
  assert.equal((await submit()).status, 202);
  assert.equal((await access("revise", stranger)).status, 404);
  agent.close();
  assert.equal((await (await access("current")).json()).document.text, secret);
  const beforeDownload = await (await metrics()).json();
  assert.equal(beforeDownload.paid, baseline.paid);
  for (const path of ["download/pdf", "download/json", "download/pdf"])
    assert.equal(await (await access(path)).text(), secret);
  const afterDownload = await (await metrics()).json();
  assert.equal(afterDownload.jobs.claimed, beforeDownload.jobs.claimed + 1);
  assert.equal(afterDownload.jobs.unclaimed, beforeDownload.jobs.unclaimed - 1);
  await db.user.update({ where: { id: user.id }, data: { tier: "FREE" } });
  assert.equal((await access("download/pdf")).status, 402);
  assert.ok(!(await (await access("current")).text()).includes(secret));
});
