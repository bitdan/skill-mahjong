import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { applyGameAction, assertPoolCanDeal, expireCounter, GameRuleError, projectGame, startGame } from '@skill-mahjong/core'
import { defaultSettings, seats } from '@skill-mahjong/shared'
import type { Command, RoomAdmission, RoomSettings, RoomSnapshot, Seat, SnapshotAck } from '@skill-mahjong/shared'
import type { PostgresRoomStore, RoomRecord } from './store.ts'

const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const hostActions = new Set(['configure', 'start', 'restart', 'awardKong', 'completeRound', 'resolveDispute', 'end'])
const simultaneousActions = new Set(['counter', 'pass', 'confirm'])

export class RoomError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status = 409) {
    super(message)
    this.code = code
    this.status = status
  }
}

export interface Identity {
  code: string
  seat: Seat
}

interface Listener {
  seat: Seat
  send: (snapshot: RoomSnapshot) => void
}

type RoomMutation = Parameters<Parameters<PostgresRoomStore['lock']>[1]>[1]

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

function context() {
  return { now: Date.now(), random: () => randomInt(0x1_0000_0000) / 0x1_0000_0000, id: randomUUID }
}

function validateSettings(settings: RoomSettings) {
  assertPoolCanDeal(settings.pool, seats.length, settings.initialCards)
}

function unavailable() {
  return new RoomError('unauthorized', '座位令牌无效或房间不存在', 401)
}

function identityOf(room: RoomRecord, token: string): Identity {
  const hash = digest(token)
  const player = room.players.find((member) => member.tokenDigest === hash)
  if (!player) throw unavailable()
  return { code: room.code, seat: player.seat }
}

export function roomCode(input: unknown) {
  if (typeof input !== 'string' || !/^[2-9A-HJ-NP-Z]{8}$/i.test(input)) {
    throw new RoomError('invalid_room_code', '房间号应为 8 位字母或数字', 400)
  }
  return input.toUpperCase()
}

export function seatToken(input: unknown) {
  if (typeof input !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input)) throw unavailable()
  return input
}

export class RoomService {
  private readonly store: PostgresRoomStore
  private readonly onBackgroundError: () => void
  private readonly listeners = new Map<string, Map<string, Listener>>()
  private readonly deadlines = new Map<string, { deadline: number; timer: ReturnType<typeof setTimeout> }>()
  private readonly queue = new Map<string, Promise<unknown>>()
  private closed = false

  constructor(store: PostgresRoomStore, onBackgroundError: () => void) {
    this.store = store
    this.onBackgroundError = onBackgroundError
  }

  async recover() {
    for (const { code, deadline } of await this.store.pendingRooms()) {
      if (deadline === null) continue
      if (deadline <= Date.now()) await this.handleTimer(code)
      else this.schedule(code, deadline)
    }
  }

  async close() {
    this.closed = true
    for (const { timer } of this.deadlines.values()) clearTimeout(timer)
    this.deadlines.clear()
    this.listeners.clear()
    await Promise.allSettled([...this.queue.values()])
  }

  async create(nickname: string, settings = defaultSettings, seat: Seat = 0): Promise<RoomAdmission> {
    validateSettings(settings)
    const token = randomBytes(32).toString('base64url')
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from({ length: 8 }, () => codeAlphabet[randomInt(codeAlphabet.length)]).join('')
      const room = await this.store.create(code, seat, nickname, digest(token), settings)
      if (room) return { roomCode: code, token, snapshot: this.snapshot(room, seat) }
    }
    throw new RoomError('room_code_unavailable', '暂时无法分配房间号，请重试', 503)
  }

  join(code: string, nickname: string, requestedSeat?: Seat): Promise<RoomAdmission> {
    return this.serial(code, async () => {
      const token = randomBytes(32).toString('base64url')
      const joined = await this.store.lock(code, async (room, tx) => {
        if (room.game) throw new RoomError('game_started', '已有对局，请使用原设备的座位令牌恢复')
        const seat = requestedSeat ?? seats.find((candidate) => !room.players.some((player) => player.seat === candidate))
        if (seat === undefined) throw new RoomError('room_full', '四个座位都已占用')
        if (room.players.some((player) => player.seat === seat)) throw new RoomError('seat_taken', '这个座位已被占用')
        const player = { roomCode: code, seat, nickname, tokenDigest: digest(token) }
        const next = { ...room, revision: room.revision + 1, players: [...room.players, player] }
        await tx.addPlayer(player)
        await tx.commit(next, { actor: seat, actionId: randomUUID(), kind: 'join', commandDigest: null })
        return { next, seat }
      })
      if (!joined) throw new RoomError('room_not_found', '房间不存在', 404)
      this.publish(joined.next)
      return { roomCode: code, token, snapshot: this.snapshot(joined.next, joined.seat) }
    })
  }

  async authenticate(code: string, token: string) {
    const identity = await this.store.lock(code, (room) => Promise.resolve(identityOf(room, token)))
    if (!identity) throw unavailable()
    return identity
  }

  refresh(code: string, credential: { token: string } | { seat: Seat }) {
    return this.serial(code, async () => {
      const result = await this.store.lock(code, async (room, tx) => {
        const seat = 'token' in credential ? identityOf(room, credential.token).seat : credential.seat
        return { room, next: await this.settleDue(room, tx), seat }
      })
      if (!result) throw unavailable()
      this.updateDeadline(result.next)
      if (result.next !== result.room) this.publish(result.next)
      return this.snapshot(result.next, result.seat)
    })
  }

  watch(identity: Identity, id: string, send: Listener['send']) {
    return this.serial(identity.code, async () => {
      const room = await this.store.lock(identity.code, (current, tx) => this.settleDue(current, tx))
      if (!room || this.closed) return
      const watching = this.listeners.get(identity.code) ?? new Map()
      watching.set(id, { seat: identity.seat, send })
      this.listeners.set(identity.code, watching)
      this.updateDeadline(room)
      this.publish(room)
    })
  }

  unwatch(code: string, id: string) {
    return this.serial(code, async () => {
      const watching = this.listeners.get(code)
      if (!watching?.delete(id)) return
      if (watching.size === 0) {
        this.listeners.delete(code)
        return
      }
      const room = await this.store.lock(code, (current) => Promise.resolve(current))
      if (room) this.publish(room)
    })
  }

  command(identity: Identity, command: Command): Promise<SnapshotAck> {
    return this.serial(identity.code, async () => {
      const result = await this.store.lock(identity.code, async (room, tx) => {
        const next = await this.settleDue(room, tx)
        const { action, gameId, revision, actionId } = command
        const contentDigest = digest(JSON.stringify({ gameId, action }, (_key, value: unknown) => {
          if (typeof value !== 'object' || value === null || Array.isArray(value)) return value
          return Object.fromEntries(Object.entries(value).sort(([first], [second]) => first.localeCompare(second)))
        }))
        try {
          const prior = await tx.priorEvent(identity.seat, actionId)
          if (prior) {
            if (prior.commandDigest !== contentDigest) {
              throw new RoomError('action_id_conflict', '该操作编号已用于另一条指令')
            }
            return { next, changed: next !== room }
          }
          if (gameId !== (next.game?.id ?? null)) {
            throw new RoomError('stale_game', '这条操作属于之前的对局，请重新同步')
          }
          if (revision > next.revision || (revision < next.revision && !simultaneousActions.has(action.type))) {
            throw new RoomError('stale_revision', '房间已更新，请根据最新状态重试')
          }
          if (hostActions.has(action.type) && identity.seat !== next.hostSeat) {
            throw new RoomError('host_only', '只有房主可以执行此操作', 403)
          }
          // 推进回合：轮到的玩家自己点，房主可以代点。
          if (action.type === 'advance' && identity.seat !== next.hostSeat && identity.seat !== next.game?.currentSeat) {
            throw new RoomError('not_your_turn', '只有轮到的玩家或房主可以推进回合', 403)
          }
          const updated = this.apply(next, identity.seat, action)
          await tx.commit(updated, { actor: identity.seat, actionId, kind: action.type, commandDigest: contentDigest })
          return { next: updated, changed: true }
        } catch (error) {
          if (!(error instanceof RoomError) && !(error instanceof GameRuleError)) throw error
          return { next, changed: next !== room, error }
        }
      })
      if (!result) throw unavailable()
      this.updateDeadline(result.next)
      if (result.changed) this.publish(result.next)
      const snapshot = this.snapshot(result.next, identity.seat)
      if (result.error) return { ok: false, code: result.error.code, message: result.error.message, snapshot }
      return { ok: true, snapshot }
    })
  }

  private apply(room: RoomRecord, seat: Seat, action: Command['action']): RoomRecord {
    const next = { ...room, revision: room.revision + 1 }
    const game = room.game
    switch (action.type) {
      case 'configure':
        if (game && game.status !== 'finished') throw new RoomError('game_started', '请结束当前对局后再调整卡池')
        validateSettings(action.settings)
        next.settings = action.settings
        break
      case 'start':
      case 'restart':
        // 简单模式没有"结束本局"，房主随时可以重新洗牌开新一局
        if (action.type === 'start' ? game !== null : game?.status !== 'finished' && game?.settings.mode !== 'simple') {
          throw new RoomError('invalid_room_state', '当前房间状态无法开局')
        }
        if (room.players.length !== seats.length) throw new RoomError('players_required', '需要四人入座才能开局')
        next.game = startGame(room.settings, context(), room.hostSeat, game?.result ?? undefined)
        break
      default:
        if (!game) throw new RoomError('game_required', '房间尚未开局')
        next.game = applyGameAction(game, seat, action, context())
    }
    return next
  }

  private async settleDue(room: RoomRecord, tx: RoomMutation) {
    const ctx = context()
    const pending = room.game?.pending
    if (!room.game || !pending || ctx.now < pending.deadline) return room
    const actionId = `counter-timeout:${room.game.id}:${pending.id}`
    if (await tx.priorEvent(-1, actionId)) return room
    const game = expireCounter(room.game, ctx)
    const next = { ...room, game, revision: room.revision + 1 }
    await tx.commit(next, { actor: -1, actionId, kind: 'counter_timeout', commandDigest: null })
    return next
  }

  private serial<T>(code: string, work: () => Promise<T>): Promise<T> {
    const next = (this.queue.get(code) ?? Promise.resolve()).catch(() => undefined).then(work)
    this.queue.set(code, next)
    return next.finally(() => {
      if (this.queue.get(code) === next) this.queue.delete(code)
    })
  }

  private snapshot(room: RoomRecord, seat: Seat): RoomSnapshot {
    const connected = new Set([...(this.listeners.get(room.code)?.values() ?? [])].map((listener) => listener.seat))
    return {
      code: room.code,
      revision: room.revision,
      serverNow: Date.now(),
      selfSeat: seat,
      hostSeat: room.hostSeat,
      settings: room.settings,
      players: room.players.map((player) => ({
        seat: player.seat,
        nickname: player.nickname,
        connected: connected.has(player.seat),
        cardCount: room.game?.hands[player.seat]?.length ?? 0,
      })).sort((left, right) => left.seat - right.seat),
      game: room.game ? projectGame(room.game, seat) : null,
    }
  }

  private publish(room: RoomRecord) {
    for (const { seat, send } of this.listeners.get(room.code)?.values() ?? []) send(this.snapshot(room, seat))
  }

  private updateDeadline(room: RoomRecord) {
    this.schedule(room.code, room.game?.pending?.deadline ?? null)
  }

  private schedule(code: string, deadline: number | null) {
    const scheduled = this.deadlines.get(code)
    if (scheduled && scheduled.deadline === deadline) return
    if (scheduled) clearTimeout(scheduled.timer)
    this.deadlines.delete(code)
    if (this.closed || deadline === null) return
    const timer = setTimeout(() => {
      this.deadlines.delete(code)
      void this.handleTimer(code).catch(() => {
        this.onBackgroundError()
        this.schedule(code, Date.now() + 1_000)
      })
    }, Math.max(0, deadline - Date.now()))
    timer.unref()
    this.deadlines.set(code, { deadline, timer })
  }

  private handleTimer(code: string) {
    return this.serial(code, async () => {
      if (this.closed) return
      const result = await this.store.lock(code, async (room, tx) => ({ room, next: await this.settleDue(room, tx) }))
      if (!result) return
      this.updateDeadline(result.next)
      if (result.room !== result.next) this.publish(result.next)
    })
  }
}
