ALTER TABLE "job_postings"
  ADD COLUMN "moderation_submitted_at" TIMESTAMP(3),
  ADD COLUMN "moderation_submitted_by_id" UUID;

ALTER TABLE "job_postings"
  ADD CONSTRAINT "job_postings_moderation_submitted_by_id_fkey"
  FOREIGN KEY ("moderation_submitted_by_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
