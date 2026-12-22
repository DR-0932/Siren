import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID, createHash } from "node:crypto";
import { SignJWT, generateKeyPair, exportJWK } from "jose";
import { createPrismaClient } from "@repo/db";
import { sendReminders } from "./reminders.ts";

// Sign local provider fixtures and intercept both outbound services before any network call.
test("Google registration, repeat login and reminder delivery", async function providers(t) {
  const url = process.env.TEST_DATABASE_URL;
  assert.ok(url);
  const db = createPrismaClient(url);
  const email = randomUUID() + "@example.org";
  const subject = randomUUID();
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: "test-client",
    GOOGLE_CLIENT_SECRET: "test-secret",
    PUBLIC_ORIGIN: "https://example.org",
    RESEND_API_KEY: "test-only",
    REMINDER_FROM: "test@example.org",
    STARTER_INR: "14.99",
  });
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const sent: string[] = [];
  const local = globalThis.fetch;
  let nonce = "",
    challenge = "";
  t.mock.method(
    globalThis,
    "fetch",
    async (input: URL | string, options: RequestInit = {}) => {
      const target = String(input);
      if (target.startsWith("http://127.0.0.1:")) return local(input, options);
      if (target === "https://www.googleapis.com/oauth2/v3/certs")
        return Response.json({ keys: [await exportJWK(publicKey)] });
      if (target === "https://oauth2.googleapis.com/token") {
        const verifier = new URLSearchParams(String(options.body)).get(
          "code_verifier",
        );
        assert.ok(verifier);
        assert.equal(
          createHash("sha256").update(verifier).digest("base64url"),
          challenge,
        );
        const id_token = await new SignJWT({
          nonce,
          email,
          email_verified: true,
          name: "Alex",
        })
          .setSubject(subject)
          .setAudience("test-client")
          .setIssuer("https://accounts.google.com")
          .setIssuedAt()
          .setExpirationTime("5m")
          .setProtectedHeader({ alg: "RS256" })
          .sign(privateKey);
        return Response.json({ id_token });
      }
      assert.equal(target, "https://api.resend.com/emails");
      sent.push(String(options.body));
      return Response.json({ id: randomUUID() });
    },
  );
  const { createApp } = await import("./app.ts");
  const server = createApp(db, randomUUID()).listen(0, "127.0.0.1");
  t.after(async () => {
    server.close();
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port;
  const start = base + "/api/auth/google";
  // Drive redirects by hand to check browser state and single-use redemption.
  async function login() {
    const redirect = await fetch(start, { redirect: "manual" });
    const params = new URL(redirect.headers.get("location")!).searchParams;
    nonce = params.get("nonce")!;
    challenge = params.get("code_challenge")!;
    const cookie = redirect.headers.get("set-cookie")!.split(";")[0];
    const callback = start + "/callback?code=test&state=";
    assert.equal(
      (await fetch(callback + "invalid", { headers: { cookie } })).status,
      400,
    );
    const result = await fetch(callback + params.get("state"), {
      headers: { cookie },
      redirect: "manual",
    });
    assert.equal(result.status, 302);
    const handoff = result.headers
      .getSetCookie()
      .find((c) => c.startsWith("googleHandoff="))!
      .split(";")[0];
    const options = { method: "POST", headers: { cookie: handoff } };
    const session = await fetch(start + "/session", options);
    assert.equal(session.status, 200);
    assert.equal((await fetch(start + "/session", options)).status, 401);
    return (await session.json()).token;
  }
  await login();
  const token = await login();
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  assert.equal(await db.account.count({ where: { userId: user.id } }), 1);
  await sendReminders(db);
  assert.equal(sent.length, 0);
  const consent = await fetch(base + "/reminders", {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ enabled: true }),
  });
  assert.equal(consent.status, 200);
  const opted = await db.user.update({
    where: { email },
    data: { reminderDue: new Date(0) },
  });
  await sendReminders(db);
  await sendReminders(db);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /finish your resume/);
  await db.user.update({
    where: { email },
    data: {
      reminderSent: null,
      resumes: { create: { title: "Test", status: "DONE", input: {} } },
    },
  });
  await sendReminders(db);
  assert.match(sent[1], /₹14\.99/);
  await fetch(base + "/reminders/unsubscribe/" + opted.unsubscribeKey, {
    method: "POST",
  });
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { email } })).reminderOptIn,
    false,
  );
});
