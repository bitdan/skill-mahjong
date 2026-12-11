import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { applyGameAction, assertPoolCanDeal, GameRuleError, projectGame, releaseSeat, seatNewcomer, startGame } from '@skill-mahjong/core'
import { defaultSettings, seats } from '@skill-mahjong/shared'
import type { Command, RoomAdmission, RoomRemoval, RoomSettings, RoomSnapshot, Seat, SnapshotAck } from '@skill-mahjong/shared'
import type { PostgresRoomStore, RoomRecord } from './store.ts'

const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const tableActions = new Set<Command['action']['type']>(['draw', 'discard', 'show', 'give', 'take', 'place', 'unplace'])
const hostActions = new Set(['configure', 'start', 'restart', 'kick', 'transferHost', 'dissolve'])
// 没人在线且这么久没有操作的房间自动关闭；房主离线这么久自动转给下一位在线玩家
export const IDLE_CLOSE_MS = 2 * 60 * 60 * 1000
export const HOST_AWAY_MS = 5 * 60 * 1000
const SWEEP_MS = 60 * 1000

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
  evict: (removal: RoomRemoval) => void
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

function closedError() {
  return new RoomError('room_closed', '这个房间已关闭或不存在', 410)
}

// 顺时针找下一位玩家，优先在线的
function nextHost(room: RoomRecord, from: Seat, online: Set<Seat>): Seat | undefined {
  const order = [1, 2, 3].map((step) => ((from + step) % seats.length) as Seat)
    .filter((seat) => room.players.some((player) => player.seat === seat))
  return order.find((seat) => online.has(seat)) ?? order[0]
}

function identityOf(room: RoomRecord, token: string): Identity {
  if (room.closed) throw closedError()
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
  private readonly queue = new Map<string, Promise<unknown>>()
  private readonly hostAway = new Map<string, number>()
  private sweeper: ReturnType<typeof setInterval> | undefined
  private lastIdleSweep = 0
  private closed = false

  constructor(store: PostgresRoomStore, onBackgroundError: () => void) {
    this.store = store
    this.onBackgroundError = onBackgroundError
  }

  start() {
    this.sweeper = setInterval(() => {
      void this.sweep().catch(() => { this.onBackgroundError() })
    }, SWEEP_MS)
    this.sweeper.unref()
  }

  // 定时检查：房主离线太久就转让；每 10 分钟关闭一次长期无人的房间
  async sweep(now = Date.now()) {
    for (const code of [...this.listeners.keys()]) {
      const online = this.onlineSeats(code)
      await this.serial(code, async () => {
        const result = await this.store.lock(code, async (room, tx) => {
          if (room.closed || online.has(room.hostSeat) || online.size === 0) {
            this.hostAway.delete(code)
            return null
          }
          const since = this.hostAway.get(code) ?? now
          this.hostAway.set(code, since)
          if (now - since < HOST_AWAY_MS) return null
          const seat = nextHost(room, room.hostSeat, online)
          if (seat === undefined || !online.has(seat)) return null
          const next = { ...room, hostSeat: seat, revision: room.revision + 1 }
          await tx.commit(next, { actor: -1, actionId: randomUUID(), kind: 'host_auto', commandDigest: null })
          this.hostAway.delete(code)
          return next
        })
        if (result) this.publish(result)
      })
    }
    if (now - this.lastIdleSweep >= 10 * SWEEP_MS) {
      this.lastIdleSweep = now
      await this.store.closeIdle(new Date(now - IDLE_CLOSE_MS), [...this.listeners.keys()])
    }
  }

  async close() {
    this.closed = true
    clearInterval(this.sweeper)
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
        if (room.closed) throw closedError()
        const seat = requestedSeat ?? seats.find((candidate) => !room.players.some((player) => player.seat === candidate))
        if (seat === undefined) throw new RoomError('room_full', '四个座位都已占用')
        if (room.players.some((player) => player.seat === seat)) throw new RoomError('seat_taken', '这个座位已被占用')
        const player = { roomCode: code, seat, nickname, tokenDigest: digest(token) }
        // 对局中坐进空位：当作新玩家，按起手张数重新发牌
        const game = room.game ? seatNewcomer(room.game, seat, context()) : null
        const next = { ...room, game, revision: room.revision + 1, players: [...room.players, player] }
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
    if (!identity) throw closedError()
    return identity
  }

  refresh(code: string, credential: { token: string } | { seat: Seat }) {
    return this.serial(code, async () => {
      const result = await this.store.lock(code, (room) => {
        const seat = 'token' in credential ? identityOf(room, credential.token).seat : credential.seat
        return Promise.resolve({ room, seat })
      })
      if (!result) throw closedError()
      return this.snapshot(result.room, result.seat)
    })
  }

  watch(identity: Identity, id: string, send: Listener['send'], evict: Listener['evict']) {
    return this.serial(identity.code, async () => {
      const room = await this.store.lock(identity.code, (current) => Promise.resolve(current))
      if (!room || this.closed) return
      if (room.closed) {
        evict({ code: identity.code, reason: 'closed', message: '这个房间已关闭' })
        return
      }
      const watching = this.listeners.get(identity.code) ?? new Map()
      watching.set(id, { seat: identity.seat, send, evict })
      this.listeners.set(identity.code, watching)
      this.publish(room)
    })
  }

  unwatch(code: string, id: string) {
    return this.serial(code, async () => {
      const watching = this.listeners.get(code)
      if (!watching?.delete(id)) return
      // 有人断线也算一次活动，避免大家锁屏打实体麻将时房间被当成闲置关掉
      await this.store.touch(code)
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
        const next = room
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
            return { next, changed: false }
          }
          if (gameId !== (next.game?.id ?? null)) {
            throw new RoomError('stale_game', '这条操作属于之前的对局，请重新同步')
          }
          // 摸牌、出牌这类牌局操作不依赖房间版本：别人同时操作也照常执行，牌在不在手里由规则检查。
          // 改设置、请人、开局这些还要求看到的是最新状态
          if (revision !== next.revision && !tableActions.has(action.type)) {
            throw new RoomError('stale_revision', '房间已更新，请根据最新状态重试')
          }
          if (hostActions.has(action.type) && identity.seat !== next.hostSeat) {
            throw new RoomError('host_only', '只有房主可以执行此操作', 403)
          }
          const updated = await this.apply(next, identity.seat, action, tx)
          // 解散：房间的全部数据直接删除
          if (action.type === 'dissolve') await tx.destroy()
          else await tx.commit(updated, { actor: identity.seat, actionId, kind: action.type, commandDigest: contentDigest })
          return { next: updated, changed: true, removed: this.removedSeats(next, updated) }
        } catch (error) {
          if (!(error instanceof RoomError) && !(error instanceof GameRuleError)) throw error
          return { next, changed: false, error }
        }
      })
      if (!result) throw unavailable()
      if ('removed' in result && result.removed) this.evict(result.next, result.removed, identity.seat)
      if (result.changed) this.publish(result.next)
      const snapshot = this.snapshot(result.next, identity.seat)
      if (result.error) return { ok: false, code: result.error.code, message: result.error.message, snapshot }
      return { ok: true, snapshot }
    })
  }

  private async apply(room: RoomRecord, seat: Seat, action: Command['action'], tx: RoomMutation): Promise<RoomRecord> {
    const next = { ...room, revision: room.revision + 1 }
    const game = room.game
    switch (action.type) {
      case 'leave':
      case 'kick': {
        const target = action.type === 'leave' ? seat : action.seat
        const player = room.players.find((member) => member.seat === target)
        if (!player) throw new RoomError('seat_empty', '这个座位没有人')
        if (action.type === 'kick' && target === seat) throw new RoomError('invalid_target', '请用「离开房间」离开自己的座位')
        await tx.removePlayer(target, action.type === 'leave' ? 'left' : 'kicked')
        next.players = room.players.filter((member) => member.seat !== target)
        if (game) {
          next.game = releaseSeat(game, target, context(), action.type === 'leave' ? '离开了房间' : '被房主请离')
        }
        // 四个人都走了就关闭房间；房主走了转给下一位
        if (next.players.length === 0) next.closed = true
        else if (target === room.hostSeat) next.hostSeat = nextHost(room, target, this.onlineSeats(room.code)) ?? next.players[0]!.seat
        break
      }
      case 'transferHost':
        if (!room.players.some((member) => member.seat === action.seat)) throw new RoomError('seat_empty', '这个座位没有人')
        if (action.seat === seat) throw new RoomError('invalid_target', '你已经是房主')
        next.hostSeat = action.seat
        break
      case 'dissolve':
        next.closed = true
        break
      case 'configure':
        validateSettings(action.settings)
        next.settings = action.settings
        break
      case 'start':
      case 'restart':
        // 没有"结束本局"，房主随时可以重新洗牌开新一局；改过的设置从新一局生效
        if (action.type === 'start' ? game !== null : game === null) {
          throw new RoomError('invalid_room_state', '当前房间状态无法开局')
        }
        if (room.players.length !== seats.length) throw new RoomError('players_required', '需要四人入座才能开局')
        next.game = startGame(room.settings, context())
        break
      default:
        if (!game) throw new RoomError('game_required', '房间尚未开局')
        next.game = applyGameAction(game, seat, action, context())
    }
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

  private onlineSeats(code: string) {
    return new Set([...(this.listeners.get(code)?.values() ?? [])].map((listener) => listener.seat))
  }

  private removedSeats(before: RoomRecord, after: RoomRecord) {
    if (after.closed) return before.players.map((player) => player.seat)
    return before.players.filter((player) => !after.players.some((member) => member.seat === player.seat)).map((player) => player.seat)
  }

  // 被请离或房间关闭的设备：通知后断开，防止它继续看到这个座位后来的手牌
  private evict(room: RoomRecord, removed: Seat[], actor: Seat) {
    const watching = this.listeners.get(room.code)
    if (!watching || removed.length === 0) return
    for (const [id, listener] of watching) {
      if (!removed.includes(listener.seat)) continue
      watching.delete(id)
      const reason = room.closed ? 'closed' : listener.seat === actor ? 'left' : 'kicked'
      const message = room.closed ? '房间已关闭' : reason === 'left' ? '你已离开房间' : '你已被房主请离座位'
      // 稍后再断开，让这条操作的确认先送达
      setTimeout(() => { listener.evict({ code: room.code, reason, message }) }, 50).unref()
    }
    if (watching.size === 0) this.listeners.delete(room.code)
  }

  private publish(room: RoomRecord) {
    for (const { seat, send } of this.listeners.get(room.code)?.values() ?? []) send(this.snapshot(room, seat))
  }


}
