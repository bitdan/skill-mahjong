import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { io, type Socket } from 'socket.io-client'
import { Pool } from 'pg'
import { defaultSettings } from '@skill-mahjong/shared'
import type { Command, RoomSnapshot, SnapshotAck } from '@skill-mahjong/shared'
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
async function roomOfFour(settings: object = { ...defaultSettings, omens: false }): Promise<Session[]> {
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
    // 牌局操作不看房间版本：拿着旧版本再摸一张也照常执行
    const concurrent = await command(secondTab.client, before, draw)
    expect(concurrent.ok).toBe(true)
    // 改设置还要求是最新状态，旧版本会被拒绝且不留记录
    const conflicting = await command(secondTab.client, before, { type: 'configure', settings: { ...before.settings, initialCards: 3 } })
    expect(conflicting).toMatchObject({ ok: false, code: 'stale_revision' })
    const after = await socketSnapshot(host.client)
    expect(after.revision).toBe(before.revision + 2)
    expect(after.game?.hand).toHaveLength(4)
    expect(after.settings.initialCards).toBe(before.settings.initialCards)
    const audit = await pool.query('SELECT kind, count(*)::int AS count FROM game_events WHERE room_code = $1 AND kind IN ($2, $3) GROUP BY kind', [before.code, 'draw', 'configure'])
    expect(audit.rows).toEqual([{ kind: 'draw', count: 2 }])

    // 房主随时可以重新洗牌开新一局
    expect((await command(host.client, after, { type: 'restart' })).ok).toBe(true)
    const restarted = await socketSnapshot(host.client)
    expect(restarted.game?.id).not.toBe(before.game?.id)
    expect(restarted.game?.hand).toHaveLength(2)
    const retriedAfterRestart = await command(host.client, before, draw, actionId)
    expect(retriedAfterRestart).toMatchObject({ ok: true, snapshot: { revision: restarted.revision, selfSeat: 0 } })
    const reusedId = await command(host.client, restarted, { type: 'restart' }, actionId)
    expect(reusedId).toMatchObject({ ok: false, code: 'action_id_conflict' })
    expect(await command(host.client, before, draw)).toMatchObject({ ok: false, code: 'stale_game' })
  }, 12_000)

  test('a shown card reaches every seat and the game survives a server restart', async () => {
    const sessions = await roomOfFour()
    const connected = await Promise.all(sessions.map(connect))
    const host = connected[0]!
    expect((await command(host.client, host.snapshot, { type: 'start' })).ok).toBe(true)
    const south = connected[1]!
    const ready = await socketSnapshot(south.client)
    const card = ready.game!.hand[0]!
    expect((await command(south.client, ready, { type: 'show', cardInstanceId: card.instanceId, target: 2 })).ok).toBe(true)
    const seen = await socketSnapshot(connected[3]!.client)
    expect(seen.game?.lastShown).toMatchObject({ skillId: card.skillId, seat: 1, target: 2 })

    await closeServer()
    await startServer()
    const restored = await connect(sessions[1]!)
    expect(restored.snapshot.game?.hand).toHaveLength(1)
    expect(restored.snapshot.game?.lastShown?.skillId).toBe(card.skillId)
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

  test('leaving frees the seat, discards the hand and hands over host; a newcomer is dealt in', async () => {
    const sessions = await roomOfFour({ ...defaultSettings, omens: false })
    const connected = await Promise.all(sessions.map(connect))
    const host = connected[0]!
    expect((await command(host.client, await socketSnapshot(host.client), { type: 'start' })).ok).toBe(true)
    const removed = new Promise<{ reason: string }>((resolve) => { host.client.once('removed', resolve) })
    const left = await command(host.client, await socketSnapshot(host.client), { type: 'leave' })
    expect(left.ok).toBe(true)
    await expect(removed).resolves.toMatchObject({ reason: 'left' })
    const south = await socketSnapshot(connected[1]!.client)
    expect(south.players.map((player) => player.seat)).toEqual([1, 2, 3])
    expect(south.hostSeat).toBe(1)
    expect(south.game?.discardCount).toBe(2)
    // 原来的凭证作废
    expect((await fetch(`${address}/api/rooms/${sessions[0]!.roomCode}`, { headers: { authorization: `Bearer ${sessions[0]!.token}` } })).status).toBe(401)
    const joined = await post(`rooms/${sessions[0]!.roomCode}/join`, { nickname: '新东家' })
    expect(joined.status).toBe(200)
    const newcomer = await joined.json() as Session
    expect(newcomer.snapshot.selfSeat).toBe(0)
    expect(newcomer.snapshot.game?.hand).toHaveLength(2)
  })

  test('host can transfer, kick and dissolve; dissolving deletes the room', async () => {
    const sessions = await roomOfFour({ ...defaultSettings, omens: false })
    const connected = await Promise.all(sessions.map(connect))
    const host = connected[0]!
    const notHost = await command(connected[2]!.client, connected[2]!.snapshot, { type: 'kick', seat: 3 })
    expect(notHost).toMatchObject({ ok: false, code: 'host_only' })
    const kickedNotice = new Promise<{ reason: string }>((resolve) => { connected[3]!.client.once('removed', resolve) })
    expect((await command(host.client, await socketSnapshot(host.client), { type: 'kick', seat: 3 })).ok).toBe(true)
    await expect(kickedNotice).resolves.toMatchObject({ reason: 'kicked' })
    expect((await command(host.client, await socketSnapshot(host.client), { type: 'transferHost', seat: 2 })).ok).toBe(true)
    const west = connected[2]!
    expect((await socketSnapshot(west.client)).hostSeat).toBe(2)
    const closedNotice = new Promise<{ reason: string }>((resolve) => { connected[1]!.client.once('removed', resolve) })
    expect((await command(west.client, await socketSnapshot(west.client), { type: 'dissolve' })).ok).toBe(true)
    await expect(closedNotice).resolves.toMatchObject({ reason: 'closed' })
    const refreshed = await fetch(`${address}/api/rooms/${sessions[0]!.roomCode}`, { headers: { authorization: `Bearer ${sessions[1]!.token}` } })
    expect(refreshed.status).toBe(410)
    expect((await post(`rooms/${sessions[0]!.roomCode}/join`, { nickname: '迟到' })).status).toBe(404)
    // 解散后房间的数据全部删除
    for (const table of ['rooms', 'room_players', 'room_departures', 'games', 'game_events']) {
      const column = table === 'rooms' ? 'code' : 'room_code'
      const left = await pool.query(`select count(*)::int as n from ${table} where ${column} = $1`, [sessions[0]!.roomCode])
      expect(left.rows[0].n).toBe(0)
    }
  })

  test('idle rooms with nobody online are closed but kept', async () => {
    const [host] = await roomOfFour({ ...defaultSettings, omens: false })
    const store = new PostgresRoomStore(pool)
    expect(await store.closeIdle(new Date(Date.now() + 60_000), [])).toContain(host!.roomCode)
    const row = await pool.query('select closed_reason from rooms where code = $1', [host!.roomCode])
    expect(row.rows[0].closed_reason).toBe('idle')
    expect((await post(`rooms/${host!.roomCode}/join`, { nickname: '迟到' })).status).toBe(410)
  })
})
