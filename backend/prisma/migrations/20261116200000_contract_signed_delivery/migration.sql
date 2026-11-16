BEGIN;

CREATE TABLE "contract_signed_outbox" (
    "id" TEXT PRIMARY KEY,
    "contract_id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMP(3)
);
CREATE INDEX "contract_signed_outbox_published_at_created_at_idx" ON "contract_signed_outbox" ("published_at", "created_at");

CREATE TABLE "recruitment_contract_inbox" (
    "event_id" TEXT PRIMARY KEY,
    "contract_id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE "contract_signed_outbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recruitment_contract_inbox" ENABLE ROW LEVEL SECURITY;
COMMIT;
