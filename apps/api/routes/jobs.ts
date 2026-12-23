import { starterPrice } from "../pricing.ts";
import express, { Router, type Request, type Response } from "express";
import { type PrismaClient } from "@repo/db";
import { validateDraftId } from "@repo/validation";
import { authControllers } from "../controllers/auth_controllers.ts";

// A free account can prepare one locked preview. It counts toward a later upgrade.
export const limits = {
  FREE: 1,
  TIER_1: 3,
  TIER_2: 10,
  TIER_3: 50,
  TESTER: Infinity,
};

// Forward only explicitly supported endpoints and server-owned credentials.
async function agent(
  path: string,
  key?: string,
  body?: Buffer | string,
  type?: string,
) {
  const secret = process.env.AGENT_SERVICE_KEY;
  if (!secret || secret.length < 32) throw new Error("Agent is not configured");
  const headers = new Headers({ "X-Agent-Service-Key": secret });
  if (key) headers.set("X-Draft-Key", key);
  if (type) headers.set("Content-Type", type);
  return fetch(
    new URL(path, process.env.AGENT_URL ?? "http://127.0.0.1:8000"),
    {
      headers,
      method: body ? "POST" : "GET",
      body: typeof body === "string" || !body ? body : new Uint8Array(body),
      redirect: "error",
      signal: AbortSignal.timeout(45000),
    },
  );
}

// Serialize creation per owner. Network calls stay outside the transaction.
async function reserve(db: PrismaClient, userId: string, requestKey: string) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: userId },
      data: { updatedAt: new Date() },
      select: { tier: true },
    });
    const existing = await tx.resume.findUnique({
      where: { userId_requestKey: { userId, requestKey } },
    });
    if (existing) return { draft: existing, created: false };
    const limit = limits[user.tier];
    if (Number.isFinite(limit)) {
      const used = await tx.resume.count({
        where: { userId, status: { not: "FAILED" } },
      });
      if (used >= limit) return null;
    }
    const draft = await tx.resume.create({
      data: { userId, requestKey, title: "Resume", input: {} },
    });
    return { draft, created: true };
  });
}

// Persist the complete version before exposing it or scheduling an email.
export async function syncDraft(db: PrismaClient, id: string) {
  const draft = await db.resume.findUniqueOrThrow({
    where: { id },
    select: { agentKey: true, status: true, updatedAt: true, content: true },
  });
  if (!draft.agentKey || draft.status !== "PROCESSING") return;
  const response = await agent("/jobs/current", draft.agentKey);
  if (response.status === 404) {
    await db.resume.updateMany({
      where: { id, updatedAt: draft.updatedAt },
      data: { status: draft.content ? "DONE" : "FAILED" },
    });
    return;
  }
  if (!response.ok) throw new Error("Draft unavailable");
  const job = await response.json();
  if (job.status === "failed" && !job.document) {
    await db.resume.updateMany({
      where: { id, updatedAt: draft.updatedAt },
      data: { status: draft.content ? "DONE" : "FAILED" },
    });
    return;
  }
  if (!job.document || !["ready", "failed"].includes(job.status)) return;
  const files = await Promise.all(
    ["pdf", "json"].map(async (kind) => {
      const file = await agent("/jobs/download/" + kind, draft.agentKey!);
      if (!file.ok) throw new Error("Incomplete draft");
      return new Uint8Array(await file.arrayBuffer());
    }),
  );
  await db.resume.updateMany({
    where: { id, status: "PROCESSING", updatedAt: draft.updatedAt },
    data: {
      status: "DONE",
      content: job,
      pdfData: files[0],
      reportData: files[1],
    },
  });
}

// Continue saving completed jobs after the browser tab closes.
export async function collectDrafts(db: PrismaClient) {
  await db.resume.updateMany({
    where: {
      status: "QUEUED",
      agentKey: null,
      requestKey: { not: null },
      createdAt: { lt: new Date(Date.now() - 10 * 60_000) },
    },
    data: { status: "FAILED" },
  });
  const pending = await db.resume.findMany({
    where: { status: "PROCESSING", agentKey: { not: null } },
    select: { id: true },
    take: 100,
  });
  for (const { id } of pending) {
    try {
      await syncDraft(db, id);
    } catch {
      console.warn("Draft collection will retry");
    }
  }
}

// Authenticate every request, including downloads and background status checks.
export function jobRoutes(db: PrismaClient, secret: string) {
  const router = Router({ strict: true, caseSensitive: true });
  router.use(authControllers(db, secret).authenticate);
  router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });

  // Forward the multipart upload once, retaining the private agent key on the server.
  async function create(req: Request, res: Response) {
    const userId = res.locals.user.id;
    const requestKey = validateDraftId(req.get("Idempotency-Key"));
    if (!requestKey.success || !Buffer.isBuffer(req.body))
      return res.status(400).json({ detail: "Invalid upload or request key." });
    const slot = await reserve(db, userId, requestKey.data);
    if (!slot)
      return res.status(402).json({
        detail: "Resume limit reached. Upgrade your plan to create more.",
      });
    const { draft, created } = slot;
    if (created) {
      try {
        const response = await agent(
          "/jobs",
          undefined,
          req.body,
          req.get("Content-Type"),
        );
        if (!response.ok) {
          await db.resume.update({
            where: { id: draft.id },
            data: { status: "FAILED" },
          });
          return res.status(response.status).json({
            detail:
              "Could not accept this resume. Check your inputs or try again.",
          });
        }
        const { token } = await response.json();
        if (typeof token !== "string" || !token)
          throw new Error("Missing agent token");
        await db.resume.update({
          where: { id: draft.id },
          data: { agentKey: token, status: "PROCESSING" },
        });
      } catch {
        await db.resume.update({
          where: { id: draft.id },
          data: { status: "FAILED" },
        });
        return res
          .status(503)
          .json({ detail: "Generation service unavailable." });
      }
    }
    res.status(202).json({ token: draft.id });
  }

  // Derive access from current database state, never from browser plan claims.
  async function access(req: Request, res: Response) {
    const userId = res.locals.user.id;
    const id = validateDraftId(req.get("X-Draft-Key"));
    if (!id.success) return res.sendStatus(404);
    const where = { id: id.data, userId };
    const draft = await db.resume.findUnique({
      where,
      select: {
        status: true,
        agentKey: true,
        user: { select: { tier: true, name: true } },
      },
    });
    if (!draft) return res.sendStatus(404);
    const locked = draft.user.tier === "FREE";
    if (locked && req.path !== "/current")
      return res.status(402).json({ detail: "Upgrade to unlock this resume." });
    if (req.path === "/current") {
      if (draft.status === "PROCESSING") await syncDraft(db, id.data);
      const current = await db.resume.findUniqueOrThrow({
        where,
        select: { status: true },
      });
      if (current.status === "FAILED")
        return res.json({
          status: "failed",
          error: "Could not generate this resume. Please try again.",
        });
      if (current.status !== "DONE")
        return res.json({ status: "processing", stage: "Preparing resume" });
      if (locked)
        return res.json({
          status: "locked",
          name: draft.user.name ?? "Your resume",
          price: starterPrice(),
          checkout: process.env.CHECKOUT_URL ?? null,
        });
      const saved = await db.resume.findUnique({
        where: { ...where, user: { tier: { not: "FREE" } } },
        select: { content: true },
      });
      if (!saved) return res.sendStatus(403);
      return res.json(saved.content);
    }
    if (draft.status !== "DONE") return res.sendStatus(409);
    if (req.path === "/revise") {
      if (!draft.agentKey) return res.sendStatus(410);
      const response = await agent(
        "/jobs/revise",
        draft.agentKey,
        JSON.stringify(req.body),
        "application/json",
      );
      if (!response.ok)
        return res.status(response.status).json({
          detail: "Edit unavailable. The editing session may have expired.",
        });
      await db.resume.update({ where, data: { status: "PROCESSING" } });
      return res.status(202).json({ status: "queued" });
    }
    const pdf = req.path === "/download/pdf";
    const saved = await db.resume.findUnique({
      where: { ...where, user: { tier: { not: "FREE" } } },
      select: { pdfData: pdf, reportData: !pdf },
    });
    const bytes = pdf ? saved?.pdfData : saved?.reportData;
    if (!bytes) return res.sendStatus(404);
    // Record one PDF claim without changing the updatedAt revision lock.
    if (pdf && req.method === "GET") {
      await db.$executeRaw`UPDATE resumes SET claimed = true
        WHERE id = ${id.data}::uuid AND claimed IS DISTINCT FROM true`;
    }
    res
      .type(pdf ? "application/pdf" : "application/json")
      .send(Buffer.from(bytes));
  }
  // Restore only the owner's handles after login on another device.
  router.get("/library", async (_req, res) => {
    const drafts = await db.resume.findMany({
      where: {
        userId: res.locals.user.id,
        status: { not: "FAILED" },
        requestKey: { not: null },
      },
      select: { id: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(drafts);
  });
  router.post(
    "/",
    express.raw({ type: "multipart/form-data", limit: "24mb" }),
    create,
  );
  router.get(["/current", "/download/pdf", "/download/json"], access);
  router.post("/revise", access);
  return router;
}
