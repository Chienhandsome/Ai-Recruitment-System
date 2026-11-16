-- CreateEnum
CREATE TYPE "SmartCaStatus" AS ENUM ('SUBMITTING', 'PENDING', 'NEEDS_RECONCILIATION', 'SUCCESS', 'REJECTED', 'EXPIRED', 'FAILED');

-- AlterEnum
ALTER TYPE "ContractSigningMethod" ADD VALUE 'SMARTCA';

-- CreateTable
CREATE TABLE "smartca_pdfs" (
    "id" TEXT NOT NULL,
    "owner_id" UUID NOT NULL,
    "object_path" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "smartca_pdfs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "smartca_sessions" (
    "id" TEXT NOT NULL,
    "contract_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "state_digest" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "token_box" TEXT,
    "token_until" TIMESTAMP(3),

    CONSTRAINT "smartca_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "smartca_bindings" (
    "user_id" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "approved_by" UUID NOT NULL,
    "approved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "smartca_bindings_pkey" PRIMARY KEY ("user_id","fingerprint")
);

-- CreateTable
CREATE TABLE "smartca_attempts" (
    "id" TEXT NOT NULL,
    "contract_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "side" TEXT NOT NULL,
    "terms_key" TEXT NOT NULL,
    "active_key" TEXT,
    "credential_id" TEXT NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "evidence" JSONB NOT NULL,
    "input_sha256" TEXT NOT NULL,
    "output_path" TEXT,
    "output_sha256" TEXT,
    "tran_id" TEXT,
    "status" "SmartCaStatus" NOT NULL DEFAULT 'SUBMITTING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "smartca_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "smartca_sessions_state_digest_key" ON "smartca_sessions"("state_digest");

-- CreateIndex
CREATE UNIQUE INDEX "smartca_sessions_contract_id_user_id_key" ON "smartca_sessions"("contract_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "smartca_attempts_active_key_key" ON "smartca_attempts"("active_key");

-- CreateIndex
CREATE UNIQUE INDEX "smartca_attempts_tran_id_key" ON "smartca_attempts"("tran_id");

-- CreateIndex
CREATE INDEX "smartca_attempts_contract_id_created_at_idx" ON "smartca_attempts"("contract_id", "created_at");

-- AddForeignKey
ALTER TABLE "smartca_sessions" ADD CONSTRAINT "smartca_sessions_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "smartca_attempts" ADD CONSTRAINT "smartca_attempts_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "smartca_pdfs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "smartca_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "smartca_bindings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "smartca_attempts" ENABLE ROW LEVEL SECURITY;
