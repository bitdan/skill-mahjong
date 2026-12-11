import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { databasePool } from './database.ts'
import { createServer } from './server.ts'
import { PostgresRoomStore } from './store.ts'

async function main() {
  const pool = databasePool(process.env.DATABASE_URL)
  pool.on('error', () => { process.stderr.write('Idle PostgreSQL connection failed\n') })
  let app: ReturnType<typeof createServer> | undefined
  let stopping = false
  const shutdown = async () => {
    if (stopping) return
    stopping = true
    try {
      await app?.close()
    } finally {
      await pool.end()
    }
  }
  try {
    const port = Number(process.env.PORT ?? 3000)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
    app = createServer({
      store: new PostgresRoomStore(pool),
      publicOrigin: process.env.PUBLIC_ORIGIN,
      trustProxy: process.env.TRUST_PROXY || undefined,
      webDist: process.env.WEB_DIST
        ? resolve(process.env.WEB_DIST)
        : fileURLToPath(new URL('../../web/dist', import.meta.url)),
    })
    await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' })
    const onSignal = () => { void shutdown().catch(() => { process.exitCode = 1 }) }
    process.once('SIGINT', onSignal)
    process.once('SIGTERM', onSignal)
  } catch {
    process.stderr.write('Server startup failed. Check its bind settings, database connection, and migrations.\n')
    process.exitCode = 1
    await shutdown()
  }
}

await main().catch(() => {
  process.stderr.write('Server startup failed. Set a valid PostgreSQL DATABASE_URL.\n')
  process.exitCode = 1
})
