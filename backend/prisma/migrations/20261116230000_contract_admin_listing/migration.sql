BEGIN;

ALTER TABLE "contracts"
    ADD COLUMN "admin_candidate_name" TEXT,
    ADD COLUMN "admin_candidate_email" TEXT,
    ADD COLUMN "admin_company_name" TEXT;

ALTER TABLE "warranty_claims"
    ADD COLUMN "admin_recruiter_name" TEXT,
    ADD COLUMN "admin_recruiter_email" TEXT;

WITH latest_revision AS (
    SELECT DISTINCT ON (contract_id) contract_id, document
    FROM contract_revisions
    ORDER BY contract_id, version DESC
), parties AS (
    SELECT c.id,
           COALESCE(r.document #>> '{application,candidate,fullName}', cp.full_name) AS candidate_name,
           COALESCE(r.document #>> '{application,candidate,email}', cp.email) AS candidate_email,
           COALESCE(r.document #>> '{application,job,recruiter,company,name}', co.name) AS company_name
    FROM contracts AS c
    JOIN applications AS a ON a.id = c.application_id
    JOIN candidate_profiles AS cp ON cp.id = a.candidate_id
    JOIN job_postings AS j ON j.id = a.job_id
    JOIN recruiter_profiles AS hr ON hr.id = j.recruiter_id
    LEFT JOIN companies AS co ON co.id = hr.company_id
    LEFT JOIN latest_revision AS r ON r.contract_id = c.id AND c.status <> 'DRAFT'
)
UPDATE contracts AS c
SET admin_candidate_name = p.candidate_name,
    admin_candidate_email = p.candidate_email,
    admin_company_name = p.company_name
FROM parties AS p WHERE p.id = c.id;

UPDATE warranty_claims AS w
SET admin_recruiter_name = u.full_name, admin_recruiter_email = u.email
FROM users AS u WHERE u.id = w.recruiter_user_id;

CREATE INDEX "contracts_updated_at_id_idx" ON "contracts"("updated_at", "id");
CREATE INDEX "warranty_claims_created_at_id_idx" ON "warranty_claims"("created_at", "id");

COMMIT;
