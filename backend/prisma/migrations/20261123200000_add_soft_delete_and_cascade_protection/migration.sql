BEGIN;

-- Add deleted_at columns for soft delete
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "job_postings" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "disputes" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);

-- Add indexes (REC-06 & Soft delete index)
CREATE INDEX IF NOT EXISTS "users_status_idx" ON "users"("status");
CREATE INDEX IF NOT EXISTS "users_created_at_idx" ON "users"("created_at");
CREATE INDEX IF NOT EXISTS "users_deleted_at_idx" ON "users"("deleted_at");

CREATE INDEX IF NOT EXISTS "job_postings_created_at_idx" ON "job_postings"("created_at");
CREATE INDEX IF NOT EXISTS "job_postings_deleted_at_idx" ON "job_postings"("deleted_at");

CREATE INDEX IF NOT EXISTS "applications_deleted_at_idx" ON "applications"("deleted_at");
CREATE INDEX IF NOT EXISTS "contracts_deleted_at_idx" ON "contracts"("deleted_at");
CREATE INDEX IF NOT EXISTS "disputes_deleted_at_idx" ON "disputes"("deleted_at");

CREATE INDEX IF NOT EXISTS "audit_logs_user_id_idx" ON "audit_logs"("user_id");
CREATE INDEX IF NOT EXISTS "audit_logs_action_idx" ON "audit_logs"("action");
CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx" ON "audit_logs"("created_at");

CREATE INDEX IF NOT EXISTS "user_roles_role_id_idx" ON "user_roles"("role_id");

-- Update Foreign Key constraints to RESTRICT cascade deletion of legal contracts and disputes
-- 1. Contract -> Application (drop cascade FK, add restrict FK)
ALTER TABLE "contracts" DROP CONSTRAINT IF EXISTS "contracts_application_id_fkey";
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_application_id_fkey" 
  FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Dispute -> Application (drop cascade FK, add restrict FK)
ALTER TABLE "disputes" DROP CONSTRAINT IF EXISTS "disputes_application_id_fkey";
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_application_id_fkey" 
  FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3. Dispute -> User (drop cascade FK, add restrict FK)
ALTER TABLE "disputes" DROP CONSTRAINT IF EXISTS "disputes_reported_by_user_id_fkey";
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_reported_by_user_id_fkey" 
  FOREIGN KEY ("reported_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
