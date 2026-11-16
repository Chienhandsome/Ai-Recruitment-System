BEGIN;

CREATE TABLE "contract_revisions" (
    "id" TEXT PRIMARY KEY,
    "contract_id" TEXT NOT NULL REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "version" INTEGER NOT NULL,
    "document" JSONB NOT NULL,
    "terms_hash" TEXT NOT NULL,
    "source_pdf_hash" TEXT,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "contract_revisions_contract_id_version_key" ON "contract_revisions" ("contract_id", "version");

ALTER TABLE "contract_revisions" ENABLE ROW LEVEL SECURITY;
COMMIT;
