ALTER TABLE "resumes" ADD COLUMN "file_sha256" TEXT;

CREATE UNIQUE INDEX "resumes_candidate_id_file_sha256_key"
ON "resumes"("candidate_id", "file_sha256");
