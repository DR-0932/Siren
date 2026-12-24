import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@repo/db";

type Owner = { id: string; userId: string };

// Older drafts may predate the public version field.
export function versionNumber(content: Prisma.JsonValue) {
  if (
    content &&
    typeof content === "object" &&
    "version" in content &&
    typeof content.version === "number"
  )
    return content.version;
  return 1;
}

// Save the prior preview, checkpoint and both downloads in the same transaction.
async function archive(tx: Prisma.TransactionClient, id: string) {
  const draft = await tx.resume.findUniqueOrThrow({ where: { id } });
  const { content, input, pdfData, reportData } = draft;
  if (!content) return;
  if (!input || !pdfData || !reportData)
    throw new Error("Incomplete saved resume");
  await tx.resumeVersion.create({
    data: {
      resumeId: id,
      version: versionNumber(content),
      content,
      input,
      pdfData,
      reportData,
      savedAt: draft.updatedAt,
    },
  });
}

// Only the first collector to claim a completed job may publish its artifacts.
export async function publishVersion(
  db: PrismaClient,
  id: string,
  updatedAt: Date,
  data: Prisma.ResumeUpdateManyMutationInput,
) {
  await db.$transaction(async (tx) => {
    const claimed = await tx.resume.updateMany({
      where: { id, status: "PROCESSING", updatedAt },
      data: { status: "DONE" },
    });
    if (!claimed.count) return;
    await archive(tx, id);
    await tx.resume.updateMany({ where: { id }, data });
  });
}

// Make a restore reversible and invalidate the worker's previous in-memory draft.
export async function restoreVersion(
  db: PrismaClient,
  owner: Owner,
  versionId: string,
  currentVersion: number,
) {
  return db.$transaction(async (tx) => {
    const saved = await tx.resumeVersion.findUnique({
      where: { id: versionId, resumeId: owner.id },
    });
    if (!saved) return 404;
    const current = await tx.resume.findUnique({
      where: { ...owner, status: "DONE", user: { tier: { not: "FREE" } } },
    });
    if (!current || versionNumber(current.content) !== currentVersion)
      return 409;
    const claimed = await tx.resume.updateMany({
      where: { ...owner, status: "DONE", updatedAt: current.updatedAt },
      data: { agentKey: randomUUID() },
    });
    if (!claimed.count) return 409;
    await archive(tx, owner.id);
    const version = currentVersion + 1;
    await tx.resume.update({
      where: owner,
      data: {
        content: {
          ...(saved.content as Prisma.JsonObject),
          version,
          status: "ready",
          error: "",
          note: "Restored version " + saved.version,
        },
        input: { ...(saved.input as Prisma.JsonObject), version },
        pdfData: saved.pdfData,
        reportData: saved.reportData,
        error: null,
      },
    });
    return 204;
  });
}
