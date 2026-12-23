-- Keep legacy downloads unknown. Only new drafts start unclaimed.
ALTER TABLE "resumes" ADD COLUMN "claimed" BOOLEAN;
ALTER TABLE "resumes" ALTER COLUMN "claimed" SET DEFAULT false;
