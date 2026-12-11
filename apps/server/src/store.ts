import { and, eq, inArray, isNull, lt, not, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { Pool } from 'pg'
import { CARD_CATALOG_VERSION } from '@skill-mahjong/cards'
import type { GameState } from '@skill-mahjong/core'
import { defaultSettings, roomSettingsSchema } from '@skill-mahjong/shared'
import type { RoomSettings, Seat } from '@skill-mahjong/shared'
import { departures, events, games, players, rooms } from './schema.ts'

// 4：只剩简单模式，旧版对局无法继续，房间回到大厅
const RULES_VERSION = 4
type PlayerRecord = typeof players.$inferSelect
type EventRecord = Pick<typeof events.$inferInsert, 'actor' | 'actionId' | 'commandDigest' | 'kind'>

export interface RoomRecord {
  code: string
  hostSeat: Seat
  settings: RoomSettings
  revision: number
  players: PlayerRecord[]
  game: GameState | null
  closed: boolean
}

function normalizeSettings(settings: unknown): RoomSettings {
  const parsed = roomSettingsSchema.safeParse(settings)
  return parsed.success ? parsed.data : defaultSettings
}

export class PostgresRoomStore {
  private readonly db

  constructor(pool: Pool) {
    this.db = drizzle({ client: pool })
  }

  async checkConnection() {
    await this.db.select({ code: rooms.code }).from(rooms).limit(1)
  }

  async create(code: string, seat: Seat, nickname: string, tokenDigest: string, settings: RoomSettings) {
    return this.db.transaction(async (tx): Promise<RoomRecord | null> => {
      const [room] = await tx.insert(rooms).values({ code, hostSeat: seat, settings })
        .onConflictDoNothing({ target: rooms.code }).returning()
      if (!room) return null
      const player = { roomCode: code, seat, nickname, tokenDigest }
      await tx.insert(players).values(player)
      return { code, hostSeat: seat, settings, revision: room.revision, players: [player], game: null, closed: false }
    })
  }

  async touch(code: string) {
    await this.db.update(rooms).set({ lastActiveAt: sql`now()` }).where(and(eq(rooms.code, code), isNull(rooms.closedAt)))
  }

  // 关闭长时间没有操作、且没人在线的房间；数据全部保留，只是标记关闭
  async closeIdle(before: Date, online: string[]) {
    const idle = and(isNull(rooms.closedAt), lt(rooms.lastActiveAt, before))
    const rows = await this.db.update(rooms)
      .set({ closedAt: new Date(), closedReason: 'idle' })
      .where(online.length ? and(idle, not(inArray(rooms.code, online))) : idle)
      .returning({ code: rooms.code })
    return rows.map((row) => row.code)
  }

  async lock<T>(
    code: string,
    work: (room: RoomRecord, mutation: {
      addPlayer: (player: PlayerRecord) => Promise<void>
      removePlayer: (seat: Seat, reason: string) => Promise<void>
      destroy: () => Promise<void>
      priorEvent: (actor: Seat | -1, actionId: string) => Promise<{ commandDigest: string | null } | undefined>
      commit: (next: RoomRecord, event: EventRecord) => Promise<void>
    }) => Promise<T>,
  ): Promise<T | null> {
    return this.db.transaction(async (tx) => {
      // Writes, membership, and timer processing all lock this same room row first.
      const [room] = await tx.select().from(rooms).where(eq(rooms.code, code)).for('update')
      if (!room) return null
      const members = await tx.select().from(players).where(eq(players.roomCode, code)).orderBy(players.seat)
      const gameRows = room.currentGameId
        ? await tx.select().from(games).where(eq(games.id, room.currentGameId))
        : []
      const storedGame = gameRows[0]
      // 旧版规则或卡表下的对局无法继续，房间回到大厅重新开局。
      const compatible = storedGame?.rulesVersion === RULES_VERSION && storedGame.catalogVersion === CARD_CATALOG_VERSION
      const current: RoomRecord = {
        code: room.code, hostSeat: room.hostSeat, revision: room.revision,
        settings: normalizeSettings(room.settings), players: members, game: compatible ? storedGame.state : null,
        closed: room.closedAt !== null,
      }
      return work(current, {
        addPlayer: async (player) => { await tx.insert(players).values(player) },
        removePlayer: async (seat, reason) => {
          const [player] = await tx.delete(players).where(and(eq(players.roomCode, code), eq(players.seat, seat))).returning()
          if (player) await tx.insert(departures).values({ ...player, reason })
        },
        destroy: async () => {
          await tx.update(rooms).set({ currentGameId: null }).where(eq(rooms.code, code))
          await tx.delete(events).where(eq(events.roomCode, code))
          await tx.delete(departures).where(eq(departures.roomCode, code))
          await tx.delete(players).where(eq(players.roomCode, code))
          await tx.delete(games).where(eq(games.roomCode, code))
          await tx.delete(rooms).where(eq(rooms.code, code))
        },
        priorEvent: async (actor, actionId) => {
          const [event] = await tx.select({ commandDigest: events.commandDigest }).from(events)
            .where(and(eq(events.roomCode, code), eq(events.actor, actor), eq(events.actionId, actionId)))
          return event
        },
        commit: async (next, event) => {
          if (next.game && next.game !== current.game) {
            const game = next.game
            const data = {
              status: 'playing' as const,
              revision: next.revision,
              state: game,
              pendingDeadline: null,
            }
            if (game.id === room.currentGameId) {
              await tx.update(games).set({ ...data, updatedAt: new Date() }).where(eq(games.id, game.id))
            } else {
              await tx.insert(games).values({
                id: game.id,
                roomCode: code,
                settings: next.settings,
                rulesVersion: RULES_VERSION,
                catalogVersion: CARD_CATALOG_VERSION,
                ...data,
              })
            }
          }
          await tx.update(rooms).set({
            hostSeat: next.hostSeat,
            settings: next.settings,
            revision: next.revision,
            currentGameId: next.game?.id ?? null,
            lastActiveAt: sql`now()`,
            ...(next.closed && !current.closed ? { closedAt: new Date(), closedReason: event.kind } : {}),
          }).where(eq(rooms.code, code))
          await tx.insert(events).values({ ...event, roomCode: code, revision: next.revision, gameId: next.game?.id })
        },
      })
    })
  }
}
