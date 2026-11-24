-- Microservice split: billing tables are now owned by billing-service (own database).
-- Core keeps the entitlement ids as plain references, so the foreign keys from
-- core tables into package_entitlements must go (new ids live in billing_db).
ALTER TABLE "cv_unlocks" DROP CONSTRAINT IF EXISTS "cv_unlocks_entitlement_id_fkey";
ALTER TABLE "candidate_jd_fit_analyses" DROP CONSTRAINT IF EXISTS "candidate_jd_fit_analyses_entitlement_id_fkey";
ALTER TABLE "candidate_profiles" DROP CONSTRAINT IF EXISTS "candidate_profiles_job_seeking_entitlement_id_fkey";

-- The legacy billing tables (service_packages, package_orders, payment_transactions,
-- package_entitlements, package_usage_logs) are intentionally NOT dropped here:
-- copy their data to billing_db first (services/billing-service/README.md),
-- then drop them in a later migration.
