import { databasePool, migrateDatabase } from './database.ts'

async function main() {
  const pool = databasePool(process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL)
  try {
    await migrateDatabase(pool)
    process.stdout.write('PostgreSQL migrations applied.\n')
  } finally {
    await pool.end()
  }
}

await main().catch(() => {
  process.stderr.write('PostgreSQL migration failed. Check the database URL, connectivity, and migration role permissions.\n')
  process.exitCode = 1
})
