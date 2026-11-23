-- AlterTable
ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "roles_deleted_at_idx" ON "roles"("deleted_at");
