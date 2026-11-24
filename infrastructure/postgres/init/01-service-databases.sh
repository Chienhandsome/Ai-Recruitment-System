#!/bin/sh
# Database per service: one database + one login per microservice.
# A service's credentials can only reach its own database.
#
# Idempotent: Postgres runs it automatically on first start; to add a database
# for a newly split service on an existing volume, run:
#   docker compose exec postgres sh /docker-entrypoint-initdb.d/01-service-databases.sh
set -eu

create_service_db() {
  db="$1"; user="$2"; password="$3"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<SQL
SELECT 'CREATE ROLE ${user} LOGIN PASSWORD ''${password}'''
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${user}')\gexec
SELECT 'CREATE DATABASE ${db} OWNER ${user}'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '${db}')\gexec
REVOKE ALL ON DATABASE ${db} FROM PUBLIC;
SQL
}

create_service_db notification_db notification_svc "${NOTIFICATION_DB_PASSWORD:-notification_svc}"
create_service_db billing_db billing_svc "${BILLING_DB_PASSWORD:-billing_svc}"
