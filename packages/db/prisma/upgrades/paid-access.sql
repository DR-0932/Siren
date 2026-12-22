-- CreateEnum
CREATE TYPE "PlanTier" AS ENUM ('FREE', 'TIER_1', 'TIER_2', 'TIER_3');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "reminderDue" TIMESTAMP(3),
ADD COLUMN     "reminderOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reminderSent" TIMESTAMP(3),
ADD COLUMN     "tier" "PlanTier" NOT NULL DEFAULT 'FREE',
ADD COLUMN     "unsubscribeKey" TEXT;

-- AlterTable
ALTER TABLE "resumes" ADD COLUMN     "agentKey" TEXT,
ADD COLUMN     "pdfData" BYTEA,
ADD COLUMN     "reportData" BYTEA,
ADD COLUMN     "requestKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "users_unsubscribeKey_key" ON "users"("unsubscribeKey");

-- CreateIndex
CREATE UNIQUE INDEX "resumes_agentKey_key" ON "resumes"("agentKey");

-- CreateIndex
CREATE UNIQUE INDEX "resumes_userId_requestKey_key" ON "resumes"("userId", "requestKey");
