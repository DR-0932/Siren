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
  const checkpoint = {
    sections: [{ title: "Header", lines: ["Private source"] }],
  };
  let restores = 0;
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
    if (req.url === "/jobs/revise") return res.writeHead(404).end();
    if (req.url === "/jobs/restore") {
      assert.equal(req.headers["x-draft-key"], privateKey);
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        assert.deepEqual(JSON.parse(body), { message: "Edit", checkpoint });
        restores++;
        res.writeHead(202).end();
      });
      return;
    }
    if (req.url === "/jobs/current")
      return res.end(
        JSON.stringify({
          status: "ready",
          stage: "Preparing the PDF",
          version: restores + 1,
          checkpoint,
          document: { text: secret },
          inlineChanges: [secret],
          review: { secret, resources: { missing: ["Docker"] } },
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
  // Public requests cannot inject state or retrieve the server's checkpoint.
  async function revise(body: object) {
    return fetch(url + "/jobs/revise", {
      method: "POST",
      headers: {
        "X-Draft-Key": token,
        Authorization: "Bearer " + owner,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }
  assert.equal((await revise({ message: "Edit", checkpoint })).status, 400);
  assert.equal((await revise({ message: "Edit" })).status, 202);
  assert.equal((await revise({ message: "Edit" })).status, 409);
  assert.equal(restores, 1);
  const restored = await (await access("current")).json();
  assert.equal(restored.checkpoint, undefined);
  assert.equal(restored.document.text, secret);
  assert.deepEqual(restored.review.resources, { missing: ["Docker"] });
  const saved = await (await access("current")).json();
  assert.deepEqual(saved.review.resources, restored.review.resources);
  // Verify ownership, reversible restores, copy retries and permanent removal.
  async function manage(
    path: string,
    method: string,
    body?: object,
    draft = token,
    bearer = owner,
    key = randomUUID(),
  ) {
    return fetch(url + "/jobs/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + bearer,
        "X-Draft-Key": draft,
        "Idempotency-Key": key,
      },
      body: JSON.stringify(body),
    });
  }
  assert.equal((await access("versions", stranger)).status, 404);
  assert.equal(
    (await manage("draft", "DELETE", undefined, token, stranger)).status,
    404,
  );
  assert.equal((await manage("title", "PATCH", { title: "   " })).status, 400);
  assert.equal(
    (await manage("title", "PATCH", { title: "Designer" })).status,
    204,
  );
  const versions = await (await access("versions")).json();
  assert.equal(versions.length, 1);
  assert.equal(versions[0].version, 1);
  assert.deepEqual(Object.keys(versions[0]).sort(), [
    "id",
    "savedAt",
    "version",
  ]);
  const restore = { versionId: versions[0].id, currentVersion: 2 };
  assert.equal((await manage("restore", "POST", restore)).status, 204);
  assert.equal((await manage("restore", "POST", restore)).status, 409);
  const current = await (await access("current")).json();
  assert.equal(current.version, 3);
  assert.equal(current.title, "Designer");
  assert.deepEqual(
    (await (await access("versions")).json()).map(
      (v: { version: number }) => v.version,
    ),
    [2, 1],
  );
  const beforeCopy = await (await metrics()).json();
  const copyKey = randomUUID();
  const copy = await (
    await manage("duplicate", "POST", undefined, token, owner, copyKey)
  ).json();
  assert.notEqual(copy.token, token);
  assert.deepEqual((await (await metrics()).json()).jobs, beforeCopy.jobs);
  assert.equal(
    (
      await (
        await manage("duplicate", "POST", undefined, token, owner, copyKey)
      ).json()
    ).token,
    copy.token,
  );
  assert.equal(
    (await (await manage("current", "GET", undefined, copy.token)).json())
      .title,
    "Copy of Designer",
  );
  assert.equal(
    (await manage("draft", "DELETE", undefined, copy.token)).status,
    204,
  );
  assert.equal(
    (await manage("current", "GET", undefined, copy.token)).status,
    404,
  );
  const deleted = await db.resume.findUniqueOrThrow({
    where: { id: copy.token },
  });
  assert.equal(deleted.pdfData, null);
  assert.equal(deleted.content, null);
  assert.deepEqual(deleted.input, {});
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
  assert.equal((await access("versions")).status, 402);
  assert.equal((await access("download/pdf")).status, 402);
  assert.ok(!(await (await access("current")).text()).includes(secret));
});
