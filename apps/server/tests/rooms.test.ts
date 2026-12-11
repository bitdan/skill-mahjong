import { randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { io, type Socket } from 'socket.io-client'
import { Pool } from 'pg'
import { defaultSettings } from '@skill-mahjong/shared'
import type { CardInstance, Command, RoomSnapshot, SnapshotAck } from '@skill-mahjong/shared'
import { migrateDatabase } from '../src/database.ts'
import { createServer } from '../src/server.ts'
import { PostgresRoomStore } from '../src/store.ts'

type Session = { roomCode: string; token: string; snapshot: RoomSnapshot }

const databaseUrl = process.env.TEST_DATABASE_URL
const schema = `mahjong_test_${randomUUID().replaceAll('-', '')}`
let admin: Pool
let pool: Pool
let server: ReturnType<typeof createServer> | undefined
let address: string
const clients: Socket[] = []

async function startServer() {
  server = createServer({ store: new PostgresRoomStore(pool), logger: false })
  address = await server.listen({ host: '127.0.0.1', port: 0 })
}

async function closeServer() {
  for (const client of clients.splice(0)) client.disconnect()
  const current = server
  server = undefined
  await current?.close()
}

async function post(path: string, body: object) {
  return fetch(`${address}/api/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// 默认关掉天象，让发牌张数和杠牌奖励可预测。
async function roomOfFour(settings: object = { ...defaultSettings, mode: 'full', omens: false }): Promise<Session[]> {
  const created = await post('rooms', { nickname: '东家', settings })
  expect(created.status).toBe(201)
  const host = await created.json() as Session
  const players = [host]
  for (const nickname of ['南家', '西家', '北家']) {
    const joined = await post(`rooms/${host.roomCode}/join`, { nickname })
    expect(joined.status).toBe(200)
    players.push(await joined.json() as Session)
  }
  return players
}

async function connect(session: Session) {
  const client = io(address, {
    auth: { roomCode: session.roomCode, token: session.token },
    forceNew: true,
    autoConnect: false,
    reconnection: false,
    timeout: 1_000,
  })
  clients.push(client)
  const firstSnapshot = new Promise<RoomSnapshot>((resolve, reject) => {
    client.once('snapshot', resolve)
    client.once('connect_error', reject)
  })
  client.connect()
  return { client, snapshot: await firstSnapshot }
}

async function socketSnapshot(client: Socket): Promise<RoomSnapshot> {
  const ack = await client.timeout(2_000).emitWithAck('snapshot') as SnapshotAck
  if (!ack.ok) throw new Error(ack.code)
  return ack.snapshot
}

function command(client: Socket, snapshot: RoomSnapshot, action: Command['action'], actionId = randomUUID()) {
  return client.timeout(2_000).emitWithAck('command', {
    actionId,
    gameId: snapshot.game?.id ?? null,
    revision: snapshot.revision,
    action,
  } satisfies Command) as Promise<SnapshotAck>
}

describe.skipIf(!databaseUrl)('PostgreSQL rooms over HTTP and Socket.IO', () => {
  beforeAll(async () => {
    if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required for database tests')
    const url = new URL(databaseUrl)
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      throw new Error('Database integration requires a dedicated loopback test PostgreSQL')
    }
    admin = new Pool({ connectionString: databaseUrl })
    await admin.query(`CREATE SCHEMA "${schema}"`)
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}` })
    await migrateDatabase(pool, schema)
    await migrateDatabase(pool, schema)
  })

  beforeEach(async () => {
    await closeServer()
    await startServer()
  })

  afterAll(async () => {
    await closeServer()
    await pool?.end()
    if (admin) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
      await admin.end()
    }
  })

  test('four independent clients see private hands and restore their own seat on reconnect', async () => {
    const sessions = await roomOfFour()
    const connected = await Promise.all(sessions.map(connect))
    const host = connected[0]!
    const fourth = connected[3]!
    const unauthorized = await command(fourth.client, fourth.snapshot, { type: 'start' })
    expect(unauthorized.ok).toBe(false)
    const started = await command(host.client, await socketSnapshot(host.client), { type: 'start' })
    expect(started.ok).toBe(true)
    const snapshots = await Promise.all(connected.map(({ client }) => socketSnapshot(client)))
    expect(snapshots.map((s) => s.selfSeat)).toEqual([0, 1, 2, 3])
    for (const snapshot of snapshots) {
      expect(snapshot.players.every((player) => player.cardCount === 2)).toBe(true)
      expect(snapshot.players.every((player) => player.connected)).toBe(true)
      expect(snapshot.game?.deckCount).toBe(83)
      expect(snapshot.game).not.toHaveProperty('hands')
      expect(snapshot.game).not.toHaveProperty('deck')
      expect(snapshot.game).not.toHaveProperty('counterResponses')
    }
    const privateHands = snapshots.map((s) => s.game?.hand ?? [])
    expect(privateHands.map((hand) => hand.length)).toEqual([2, 2, 2, 2])
    expect(new Set(privateHands.flat().map((card) => card.instanceId)).size).toBe(8)

    fourth.client.disconnect()
    const restored = await connect(sessions[3]!)
    expect(restored.snapshot.selfSeat).toBe(3)
    expect(restored.snapshot.game?.hand).toEqual(privateHands[3])
    const badToken = randomBytes(32).toString('base64url')
    const hostWithForeignToken = await fetch(`${address}/api/rooms/${sessions[0]!.roomCode}`, {
      headers: { authorization: `Bearer ${badToken}` },
    })
    expect(hostWithForeignToken.status).toBe(401)
    expect(hostWithForeignToken.headers.get('cache-control')).toContain('no-store')
    const restoredHttp = await fetch(`${address}/api/rooms/${sessions[0]!.roomCode}`, {
      headers: { authorization: `Bearer ${sessions[3]!.token}` },
    })
    expect(await restoredHttp.json()).toMatchObject({ ok: true, snapshot: { selfSeat: 3, game: { hand: privateHands[3] } } })
  }, 12_000)

  test('parallel retries draw exactly once and stale commands leave no audit event', async () => {
    const [session] = await roomOfFour()
    const host = await connect(session!)
    expect((await command(host.client, host.snapshot, { type: 'start' })).ok).toBe(true)
    const gameStarted = await socketSnapshot(host.client)
    expect((await command(host.client, gameStarted, { type: 'awardKong', seat: 0 })).ok).toBe(true)
    const secondTab = await connect(session!)
    const before = await socketSnapshot(host.client)
    const actionId = randomUUID()
    const draw = { type: 'draw' } as const
    const [first, duplicate] = await Promise.all([
      command(host.client, before, draw, actionId),
      command(secondTab.client, before, draw, actionId),
    ])
    expect(first.ok).toBe(true)
    expect(duplicate.ok).toBe(true)
    const conflicting = await command(secondTab.client, before, draw)
    expect(conflicting).toMatchObject({ ok: false, code: 'stale_revision' })
    const after = await socketSnapshot(host.client)
    expect(after.revision).toBe(before.revision + 1)
    expect(after.game?.hand).toHaveLength(3)
    const audit = await pool.query('SELECT count(*)::int AS count FROM game_events WHERE room_code = $1 AND kind = $2', [before.code, 'draw'])
    expect(audit.rows[0]?.count).toBe(1)

    expect((await command(host.client, after, { type: 'end', winner: 0 })).ok).toBe(true)
    const ended = await socketSnapshot(host.client)
    expect((await command(host.client, ended, { type: 'restart' })).ok).toBe(true)
    const restarted = await socketSnapshot(host.client)
    expect(restarted.game?.id).not.toBe(before.game?.id)
    expect(restarted.game?.hand).toHaveLength(2)
    const retriedAfterRestart = await command(host.client, before, draw, actionId)
    expect(retriedAfterRestart).toMatchObject({ ok: true, snapshot: { revision: restarted.revision, selfSeat: 0 } })
    const reusedId = await command(host.client, restarted, { type: 'end' }, actionId)
    expect(reusedId).toMatchObject({ ok: false, code: 'action_id_conflict' })
    expect(await command(host.client, before, draw)).toMatchObject({ ok: false, code: 'stale_game' })
  }, 12_000)

  test('recovers a submitted pass and commits a single timeout after restart', async () => {
    const sessions = await roomOfFour({
      ...defaultSettings,
      mode: 'full',
      omens: false,
      pool: { mode: 'custom', copies: { '07': 20, '27': 20, '31': 20 } },
      counterSeconds: 3,
    })
    const host = await connect(sessions[0]!)
    expect((await command(host.client, host.snapshot, { type: 'start' })).ok).toBe(true)
    const gameId = (await socketSnapshot(host.client)).game!.id
    // Make the scenario independent of the secure shuffle while preserving all card instances.
    const saved = await pool.query<{ state: { deck: CardInstance[]; hands: CardInstance[][] } }>(
      'SELECT state FROM games WHERE id = $1',
      [gameId],
    )
    const state = saved.rows[0]!.state
    const cards = [...state.deck, ...state.hands.flat()]
    const assignment = [['07', '07'], ['27', '07'], ['31', '07'], ['07', '07']]
    state.hands = assignment.map((hand) => hand.map((skillId) =>
      cards.splice(cards.findIndex((card) => card.skillId === skillId), 1)[0]!))
    state.deck = cards
    await pool.query('UPDATE games SET state = $1 WHERE id = $2', [state, gameId])
    const ready = await socketSnapshot(host.client)
    // 推进回合只允许轮到的人或房主
    const bystander = await connect(sessions[3]!)
    const refused = await command(bystander.client, bystander.snapshot, { type: 'advance' })
    expect(refused).toMatchObject({ ok: false, code: 'not_your_turn' })
    bystander.client.disconnect()
    const card = ready.game!.hand.find((entry) => entry.skillId === '07')!
    const played = await command(host.client, ready, {
      type: 'play',
      cardInstanceId: card.instanceId,
      options: { targets: [1], conditionsConfirmed: true },
    })
    expect(played.ok).toBe(true)
    const pending = (await socketSnapshot(host.client)).game!.pending!
    expect(pending.counters).toHaveLength(0)
    const observer = await connect(sessions[2]!)
    const cancellation = observer.snapshot.game!.hand.find((entry) => entry.skillId === '31')!
    const response = await command(observer.client, observer.snapshot, { type: 'pass', pendingId: pending.id })
    expect(response).toMatchObject({ ok: true, snapshot: { game: { pending: { myResponded: true } } } })

    await closeServer()
    await startServer()
    const target = await connect(sessions[1]!)
    expect(target.snapshot.game?.pending).toMatchObject({ id: pending.id, deadline: pending.deadline })
    expect(target.snapshot.game?.pending?.counters).toHaveLength(target.snapshot.game?.hand.filter((entry) => entry.skillId === '27').length ?? 0)
    const observerRestored = await connect(sessions[2]!)
    expect(observerRestored.snapshot.game?.pending?.myResponded).toBe(true)
    expect(observerRestored.snapshot.game?.hand.some((entry) => entry.instanceId === cancellation.instanceId)).toBe(true)
    await closeServer()

    await delay(Math.max(0, pending.deadline - Date.now() + 20))
    await startServer()
    const restored = await connect(sessions[0]!)
    expect(restored.snapshot.game?.pending).toBeNull()
    // 没人反制，横刀夺爱生效，等待线下确认
    expect(restored.snapshot.game?.status).toBe('confirming')
    expect(restored.snapshot.game?.discardCount).toBe(1)
    expect(restored.snapshot.game?.hand.some((entry) => entry.instanceId === card.instanceId)).toBe(false)
    const restoredObserver = await connect(sessions[2]!)
    expect(restoredObserver.snapshot.game?.hand.some((entry) => entry.instanceId === cancellation.instanceId)).toBe(true)

    await closeServer()
    await startServer()
    const audit = await pool.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM game_events WHERE game_id = $1 AND kind = $2',
      [gameId, 'counter_timeout'],
    )
    expect(audit.rows[0]?.total).toBe(1)
  }, 12_000)

  test('rejects a different browser origin for HTTP and Socket.IO', async () => {
    const foreignOrigin = 'https://different.example'
    const response = await fetch(`${address}/api/rooms`, {
      method: 'POST',
      headers: { origin: foreignOrigin, 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: '东家' }),
    })
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ ok: false, code: 'origin_rejected' })

    const [host] = await roomOfFour()
    const client = io(address, {
      auth: { roomCode: host!.roomCode, token: host!.token },
      extraHeaders: { origin: foreignOrigin },
      transports: ['polling'],
      forceNew: true,
      autoConnect: false,
      reconnection: false,
      timeout: 1_000,
    })
    clients.push(client)
    const rejected = new Promise<unknown>((resolve) => client.once('connect_error', resolve))
    client.connect()
    await expect(rejected).resolves.toBeInstanceOf(Error)
    expect(client.connected).toBe(false)
  })
})
