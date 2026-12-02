-- Candidates apply with their profile; a CV is an optional attachment.
-- Deleting a CV must no longer delete the applications that referenced it.

-- AlterTable
ALTER TABLE "applications" ALTER COLUMN "resume_id" DROP NOT NULL;

-- DropForeignKey
ALTER TABLE "applications" DROP CONSTRAINT "applications_resume_id_fkey";

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_resume_id_fkey" FOREIGN KEY ("resume_id") REFERENCES "resumes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
