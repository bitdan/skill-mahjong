import { bigint, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { GameState } from '@skill-mahjong/core'
import type { GameStatus, RoomSettings, Seat } from '@skill-mahjong/shared'

export const rooms = pgTable('rooms', {
  code: text('code').primaryKey(),
  hostSeat: smallint('host_seat').$type<Seat>().notNull(),
  settings: jsonb('settings').$type<RoomSettings>().notNull(),
  revision: integer('revision').notNull().default(0),
  currentGameId: uuid('current_game_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const players = pgTable('room_players', {
  roomCode: text('room_code').notNull(),
  seat: smallint('seat').$type<Seat>().notNull(),
  nickname: text('nickname').notNull(),
  tokenDigest: text('token_digest').notNull(),
}, (table) => [primaryKey({ columns: [table.roomCode, table.seat] })])

export const games = pgTable('games', {
  id: uuid('id').primaryKey(),
  roomCode: text('room_code').notNull(),
  status: text('status').$type<GameStatus>().notNull(),
  revision: integer('revision').notNull(),
  state: jsonb('state').$type<GameState>().notNull(),
  settings: jsonb('settings').$type<RoomSettings>().notNull(),
  catalogVersion: text('catalog_version').notNull(),
  rulesVersion: integer('rules_version').notNull(),
  pendingDeadline: bigint('pending_deadline', { mode: 'number' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const events = pgTable('game_events', {
  roomCode: text('room_code').notNull(),
  actor: smallint('actor').$type<Seat | -1>().notNull(),
  actionId: text('action_id').notNull(),
  gameId: uuid('game_id'),
  revision: integer('revision').notNull(),
  kind: text('kind').notNull(),
  commandDigest: text('command_digest'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.roomCode, table.actor, table.actionId] })])
