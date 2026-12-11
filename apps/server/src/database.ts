import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

export function databasePool(connectionString: string | undefined) {
  if (!connectionString) throw new Error('DATABASE_URL is required')
  if (!['postgres:', 'postgresql:'].includes(new URL(connectionString).protocol)) {
    throw new Error('DATABASE_URL must use PostgreSQL')
  }
  return new Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 10_000,
  })
}

export async function migrateDatabase(pool: Pool, migrationsSchema = 'drizzle') {
  await migrate(drizzle({ client: pool }), {
    migrationsFolder: fileURLToPath(new URL('../migrations/', import.meta.url)),
    migrationsSchema,
  })
}
