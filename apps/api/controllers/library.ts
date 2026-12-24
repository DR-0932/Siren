import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@repo/db";
import {
  validateDraftId,
  validateRestore,
  validateTitle,
} from "@repo/validation";
import type { Request, Response, NextFunction } from "express";
import { restoreVersion } from "../services/versions.ts";
import { reserve } from "../services/quota.ts";

// Authorize the owner before looking up any historical artifacts.
export function libraryControllers(db: PrismaClient) {
  // A deleted resume retains only its quota record, never a usable handle.
  async function owner(req: Request, res: Response, next: NextFunction) {
    const id = validateDraftId(req.get("X-Draft-Key"));
    if (!id.success) return res.sendStatus(404);
    const where = {
      id: id.data,
      userId: res.locals.user.id,
      requestKey: { not: null },
    };
    const draft = await db.resume.findUnique({
      where,
      select: { status: true, user: { select: { tier: true } } },
    });
    if (!draft) return res.sendStatus(404);
    if (draft.status !== "DONE") return res.sendStatus(409);
    if (draft.user.tier === "FREE" && req.method !== "DELETE")
      return res.sendStatus(402);
    res.locals.draft = where;
    next();
  }

  // Return only timestamps and version identifiers for the history dialog.
  async function versions(_req: Request, res: Response) {
    res.json(
      await db.resumeVersion.findMany({
        where: { resumeId: res.locals.draft.id },
        select: { id: true, version: true, savedAt: true },
        orderBy: { version: "desc" },
      }),
    );
  }

  // Preserve the latest export as a history entry before restoring an older one.
  async function restore(req: Request, res: Response) {
    const parsed = validateRestore(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const { versionId, currentVersion } = parsed.data;
    const status = await restoreVersion(
      db,
      res.locals.draft,
      versionId,
      currentVersion,
    );
    if (status === 409)
      return res
        .status(409)
        .json({ detail: "This draft changed. Reload it before restoring." });
    res.sendStatus(status);
  }

  // Change the library title without changing the exported resume.
  async function rename(req: Request, res: Response) {
    const parsed = validateTitle(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ detail: "Enter a title of 1 to 100 characters." });
    const result = await db.resume.updateMany({
      where: { ...res.locals.draft, status: "DONE" },
      data: parsed.data,
    });
    res.sendStatus(result.count ? 204 : 409);
  }

  // Clear stored artifacts and history while preserving the cumulative usage count.
  async function remove(_req: Request, res: Response) {
    const removed = await db.$transaction(async (tx) => {
      const result = await tx.resume.updateMany({
        where: { ...res.locals.draft, status: "DONE" },
        data: {
          title: "Deleted",
          deletedAt: new Date(),
          targetRole: null,
          requestKey: null,
          agentKey: null,
          input: {},
          content: Prisma.DbNull,
          pdfData: null,
          reportData: null,
          error: null,
        },
      });
      if (!result.count) return false;
      const resumeId = res.locals.draft.id;
      await tx.resumeVersion.deleteMany({ where: { resumeId } });
      await tx.resumeFile.deleteMany({ where: { resumeId } });
      return true;
    });
    res.sendStatus(removed ? 204 : 409);
  }

  // Reserve an ordinary slot and detach the copy from the original worker session.
  async function duplicate(req: Request, res: Response) {
    const key = validateDraftId(req.get("Idempotency-Key"));
    if (!key.success) return res.sendStatus(400);
    const slot = await reserve(db, res.locals.user.id, key.data);
    if (!slot)
      return res.status(402).json({ detail: "No resume credits remaining." });
    if (slot.created) {
      const original = await db.resume.findUnique({
        where: {
          ...res.locals.draft,
          status: "DONE",
          user: { tier: { not: "FREE" } },
        },
      });
      if (!original?.content || !original.input) {
        await db.resume.update({
          where: { id: slot.draft.id },
          data: { status: "FAILED" },
        });
        return res.sendStatus(409);
      }
      await db.resume.update({
        where: { id: slot.draft.id },
        data: {
          isCopy: true,
          title: ("Copy of " + original.title).slice(0, 100),
          status: "DONE",
          agentKey: randomUUID(),
          content: {
            ...(original.content as Prisma.JsonObject),
            version: 1,
            note: "",
            inlineChanges: [],
          },
          input: { ...(original.input as Prisma.JsonObject), version: 1 },
          pdfData: original.pdfData,
          reportData: original.reportData,
        },
      });
    }
    res.json({ token: slot.draft.id });
  }
  return { owner, versions, restore, rename, remove, duplicate };
}
