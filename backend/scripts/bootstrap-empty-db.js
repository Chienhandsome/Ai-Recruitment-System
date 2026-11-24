/* eslint-disable */
// Runs before `prisma migrate deploy` in the container.
//
// The migration history cannot build a database from scratch: some tables
// (job_categories, job_certificates, candidate_proofs, ...) were created with
// `prisma db push` on Supabase and never got a migration. For an EMPTY database
// this script instead creates the schema straight from schema.prisma, adds the
// SQL-only objects migrations define, and records every existing migration as
// applied. Later migrations then apply normally. Non-empty databases are left
// untouched.
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');

// Objects that schema.prisma cannot express (kept in sync with migrations).
const EXTRA_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS "talent_invitations_one_pending"
  ON "talent_invitations"("recruiter_user_id", "candidate_id", "job_id")
  WHERE "status" = 'PENDING';
`;

const MIGRATIONS_TABLE = `
CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  "id" VARCHAR(36) PRIMARY KEY NOT NULL,
  "checksum" VARCHAR(64) NOT NULL,
  "finished_at" TIMESTAMPTZ,
  "migration_name" VARCHAR(255) NOT NULL,
  "logs" TEXT,
  "rolled_back_at" TIMESTAMPTZ,
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "applied_steps_count" INTEGER NOT NULL DEFAULT 0
);`;

async function main() {
  const prisma = new PrismaClient({
    datasourceUrl: process.env.DIRECT_URL || process.env.DATABASE_URL,
  });
  try {
    const [{ tables }] = await prisma.$queryRawUnsafe(
      `select count(*)::int as tables from pg_tables where schemaname = 'public'`,
    );
    if (tables > 0) {
      console.log(`[bootstrap] database has ${tables} tables, skipping`);
      return;
    }

    console.log('[bootstrap] empty database: creating schema from schema.prisma');
    const root = path.resolve(__dirname, '..');
    const prismaBin = path.join(root, 'node_modules', '.bin', 'prisma');
    const sql = execFileSync(
      prismaBin,
      ['migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'prisma/schema.prisma', '--script'],
      { cwd: root, encoding: 'utf8' },
    );
    const file = path.join(os.tmpdir(), 'core-init.sql');
    fs.writeFileSync(file, sql + '\n' + EXTRA_SQL);
    execFileSync(
      prismaBin,
      ['db', 'execute', '--file', file, '--schema', 'prisma/schema.prisma'],
      { cwd: root, stdio: 'inherit' },
    );

    const dir = path.join(root, 'prisma', 'migrations');
    const names = fs
      .readdirSync(dir)
      .filter((name) => fs.existsSync(path.join(dir, name, 'migration.sql')))
      .sort();
    await prisma.$executeRawUnsafe(MIGRATIONS_TABLE);
    for (const name of names) {
      const checksum = crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(dir, name, 'migration.sql')))
        .digest('hex');
      await prisma.$executeRawUnsafe(
        `insert into "_prisma_migrations" (id, checksum, migration_name, finished_at, applied_steps_count, logs)
         values ($1, $2, $3, now(), 1, 'baselined from schema.prisma')`,
        crypto.randomUUID(),
        checksum,
        name,
      );
    }
    console.log(`[bootstrap] schema created, ${names.length} migrations marked as applied`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('[bootstrap] failed:', error);
  process.exit(1);
});
