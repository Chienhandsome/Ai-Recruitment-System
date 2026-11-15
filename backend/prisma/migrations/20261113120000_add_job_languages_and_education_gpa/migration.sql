-- CreateTable
CREATE TABLE "job_languages" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "proficiency" TEXT,
    "requirement_type" "SkillRequirementType" NOT NULL DEFAULT 'PREFERRED',

    CONSTRAINT "job_languages_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "educations"
ADD COLUMN "gpa" DOUBLE PRECISION,
ADD COLUMN "gpa_scale" DOUBLE PRECISION,
ADD COLUMN "academic_honors" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "job_languages_job_id_language_key" ON "job_languages"("job_id", "language");

-- AddForeignKey
ALTER TABLE "job_languages" ADD CONSTRAINT "job_languages_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "job_postings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

