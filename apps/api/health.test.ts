import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { createPrismaClient } from "@repo/db";
import { createApp } from "./app.ts";

// A failed private dependency should stop routing without triggering a restart.
test("health probes distinguish a live API from a ready stack", async function health(t) {
  const url = process.env.TEST_DATABASE_URL;
  assert.ok(url);
  const db = createPrismaClient(url);
  const key = randomUUID();
  const agent = createServer((req, res) => {
    assert.equal(req.url, "/health/ready");
    res.writeHead(req.headers["x-agent-service-key"] === key ? 204 : 403).end();
  }).listen(0, "127.0.0.1");
  const api = createApp(db, randomUUID()).listen(0, "127.0.0.1");

  t.after(async () => {
    agent.close();
    api.close();
    await db.$disconnect();
  });

  await Promise.all([once(agent, "listening"), once(api, "listening")]);
  const worker = agent.address();
  const server = api.address();
  assert.ok(worker && typeof worker !== "string");
  assert.ok(server && typeof server !== "string");
  process.env.AGENT_URL = "http://127.0.0.1:" + worker.port;
  const base = "http://127.0.0.1:" + server.port + "/health/";

  process.env.AGENT_SERVICE_KEY = randomUUID();
  assert.equal((await fetch(base + "live")).status, 204);
  const denied = await fetch(base + "ready");
  assert.equal(denied.status, 503);
  assert.equal(await denied.text(), "");

  process.env.AGENT_SERVICE_KEY = key;
  assert.equal((await fetch(base + "ready")).status, 204);

  // Exercise Prisma's real connection failure without stopping the shared database.
  const offline = createPrismaClient(
    "postgresql://localhost:1/offline?connect_timeout=1",
  );
  const isolated = createApp(offline, randomUUID()).listen(0, "127.0.0.1");
  t.after(async () => {
    isolated.close();
    await offline.$disconnect();
  });
  await once(isolated, "listening");
  const address = isolated.address();
  assert.ok(address && typeof address !== "string");
  const failed = await fetch(
    "http://127.0.0.1:" + address.port + "/health/ready",
  );
  assert.equal(failed.status, 503);
  assert.equal(await failed.text(), "");
});
