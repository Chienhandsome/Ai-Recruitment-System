-- notification-service owns notifications (notification_db). Remove the
-- legacy copy from core so each piece of data has exactly one owner.
--
-- Do NOT apply to the shared Supabase database while the old monolith on
-- `main` (Render) still reads this table. Fresh databases (AWS) are built from
-- schema.prisma and never contain it; data moves to notification_db via
-- deploy/scripts/import-from-supabase.sh.

ALTER TABLE IF EXISTS "notifications" DROP CONSTRAINT IF EXISTS "notifications_application_id_fkey";
ALTER TABLE IF EXISTS "notifications" DROP CONSTRAINT IF EXISTS "notifications_recipient_user_id_fkey";
DROP TABLE IF EXISTS "notifications";
DROP TYPE IF EXISTS "NotificationStatus";
