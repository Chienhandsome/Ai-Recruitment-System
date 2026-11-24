#!/bin/sh
# Database per service: one database + one login per microservice.
# A service's credentials can only reach its own database.
set -eu

create_service_db() {
  db="$1"; user="$2"; password="$3"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<SQL
CREATE ROLE ${user} LOGIN PASSWORD '${password}';
CREATE DATABASE ${db} OWNER ${user};
REVOKE ALL ON DATABASE ${db} FROM PUBLIC;
SQL
}

create_service_db notification_db notification_svc "${NOTIFICATION_DB_PASSWORD:-notification_svc}"
