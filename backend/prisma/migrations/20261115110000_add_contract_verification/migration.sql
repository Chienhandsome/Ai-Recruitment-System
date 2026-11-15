-- CreateEnum
CREATE TYPE "VerificationKind" AS ENUM ('CANDIDATE', 'COMPANY', 'SIGNER');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED');

-- CreateTable
CREATE TABLE "contract_verifications" (
    "id" TEXT NOT NULL,
    "kind" "VerificationKind" NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "scope_key" TEXT NOT NULL,
    "active_key" TEXT,
    "submitted_by_id" UUID NOT NULL,
    "legal_name" TEXT NOT NULL,
    "registration" TEXT,
    "authority" TEXT,
    "expires_at" TIMESTAMP(3),
    "object_path" TEXT NOT NULL,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "contract_verifications_active_key_key" ON "contract_verifications"("active_key");

-- CreateIndex
CREATE INDEX "contract_verifications_scope_key_status_created_at_idx" ON "contract_verifications"("scope_key", "status", "created_at");

-- CreateIndex
CREATE INDEX "contract_verifications_status_created_at_idx" ON "contract_verifications"("status", "created_at");

ALTER TABLE "contract_signing_otps" ADD COLUMN "verification_key" TEXT;
ALTER TABLE "contract_verifications" ENABLE ROW LEVEL SECURITY;
