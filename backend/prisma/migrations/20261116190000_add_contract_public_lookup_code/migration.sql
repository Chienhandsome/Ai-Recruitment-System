ALTER TABLE "contracts" ADD COLUMN "public_lookup_code" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "contracts_public_lookup_code_key" ON "contracts"("public_lookup_code");
