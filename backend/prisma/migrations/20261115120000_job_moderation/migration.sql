ALTER TYPE "JobStatus" ADD VALUE 'PENDING_REVIEW';
ALTER TYPE "JobStatus" ADD VALUE 'CHANGES_REQUESTED';

ALTER TABLE "job_postings"
  ADD COLUMN "moderation_approved_at" TIMESTAMP(3),
  ADD COLUMN "moderation_locked_at" TIMESTAMP(3),
  ADD COLUMN "moderation_reason" TEXT;

UPDATE "job_postings"
SET "moderation_approved_at" = COALESCE("published_at", "created_at"),
    "published_at" = COALESCE("published_at", "created_at")
WHERE "status" = 'PUBLISHED' OR ("status" IN ('PAUSED', 'CLOSED') AND "published_at" IS NOT NULL);
