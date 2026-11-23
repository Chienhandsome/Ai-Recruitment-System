-- CreateEnum
CREATE TYPE "CompanyVerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN "tax_code" TEXT,
ADD COLUMN "business_license_url" TEXT,
ADD COLUMN "status" "CompanyVerificationStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN "rejection_reason" TEXT,
ADD COLUMN "verified_at" TIMESTAMP(3),
ADD COLUMN "verified_by_id" UUID;

-- CreateIndex
CREATE INDEX "companies_status_idx" ON "companies"("status");
CREATE INDEX "companies_tax_code_idx" ON "companies"("tax_code");
CREATE INDEX "companies_deleted_at_idx" ON "companies"("deleted_at");

-- AddForeignKey
ALTER TABLE "companies" ADD CONSTRAINT "companies_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
