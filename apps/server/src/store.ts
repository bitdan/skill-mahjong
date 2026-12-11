import { and, eq, isNotNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import type { Pool } from 'pg'
import { CARD_CATALOG_VERSION } from '@skill-mahjong/cards'
import type { GameState } from '@skill-mahjong/core'
import { defaultSettings, roomSettingsSchema } from '@skill-mahjong/shared'
import type { RoomSettings, Seat } from '@skill-mahjong/shared'
import { events, games, players, rooms } from './schema.ts'

const RULES_VERSION = 2
type PlayerRecord = typeof players.$inferSelect
type EventRecord = Pick<typeof events.$inferInsert, 'actor' | 'actionId' | 'commandDigest' | 'kind'>

export interface RoomRecord {
  code: string
  hostSeat: Seat
  settings: RoomSettings
  revision: number
  players: PlayerRecord[]
  game: GameState | null
}

function normalizeSettings(settings: unknown): RoomSettings {
  const parsed = roomSettingsSchema.safeParse(settings)
  return parsed.success ? parsed.data : defaultSettings
}

function pendingDeadline(game: GameState) {
  return game.pending?.deadline ?? null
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
      return { code, hostSeat: seat, settings, revision: room.revision, players: [player], game: null }
    })
  }

  async pendingRooms() {
    return this.db.select({ code: games.roomCode, deadline: games.pendingDeadline })
      .from(games)
      .innerJoin(rooms, and(eq(rooms.code, games.roomCode), eq(rooms.currentGameId, games.id)))
      .where(isNotNull(games.pendingDeadline))
  }

  async lock<T>(
    code: string,
    work: (room: RoomRecord, mutation: {
      addPlayer: (player: PlayerRecord) => Promise<void>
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
      const current = {
        ...room, settings: normalizeSettings(room.settings), players: members, game: compatible ? storedGame.state : null,
      }
      return work(current, {
        addPlayer: async (player) => { await tx.insert(players).values(player) },
        priorEvent: async (actor, actionId) => {
          const [event] = await tx.select({ commandDigest: events.commandDigest }).from(events)
            .where(and(eq(events.roomCode, code), eq(events.actor, actor), eq(events.actionId, actionId)))
          return event
        },
        commit: async (next, event) => {
          if (next.game && next.game !== current.game) {
            const game = next.game
            const data = {
              status: game.status,
              revision: next.revision,
              state: game,
              pendingDeadline: pendingDeadline(game),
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
            settings: next.settings,
            revision: next.revision,
            currentGameId: next.game?.id ?? null,
          }).where(eq(rooms.code, code))
          await tx.insert(events).values({ ...event, roomCode: code, revision: next.revision, gameId: next.game?.id })
        },
      })
    })
  }
}
