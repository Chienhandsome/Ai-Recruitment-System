BEGIN;

CREATE TABLE "offer_accepted_outbox" (
    "id" TEXT PRIMARY KEY,
    "offer_id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "offer_version" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMP(3)
);
CREATE INDEX "offer_accepted_outbox_published_at_created_at_idx" ON "offer_accepted_outbox" ("published_at", "created_at");

CREATE TABLE "contract_accepted_offers" (
    "event_id" TEXT PRIMARY KEY,
    "offer_id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "offer_version" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "contract_accepted_offers_application_id_offer_version_idx" ON "contract_accepted_offers" ("application_id", "offer_version");

ALTER TABLE "offer_accepted_outbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contract_accepted_offers" ENABLE ROW LEVEL SECURITY;
COMMIT;
