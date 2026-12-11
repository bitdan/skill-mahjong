import { bigint, bigserial, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { GameState } from '@skill-mahjong/core'
import type { RoomSettings, Seat } from '@skill-mahjong/shared'

export const rooms = pgTable('rooms', {
  code: text('code').primaryKey(),
  hostSeat: smallint('host_seat').$type<Seat>().notNull(),
  settings: jsonb('settings').$type<RoomSettings>().notNull(),
  revision: integer('revision').notNull().default(0),
  currentGameId: uuid('current_game_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastActiveAt: timestamp('last_active_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  closedReason: text('closed_reason'),
})

// 离开或被请离的玩家，座位释放后记录保留在这里
export const departures = pgTable('room_departures', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  roomCode: text('room_code').notNull(),
  seat: smallint('seat').$type<Seat>().notNull(),
  nickname: text('nickname').notNull(),
  tokenDigest: text('token_digest').notNull(),
  reason: text('reason').notNull(),
  leftAt: timestamp('left_at', { withTimezone: true }).notNull().defaultNow(),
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
  // 只剩简单模式后恒为 playing；列和约束沿用旧表结构
  status: text('status').$type<'playing' | 'countering' | 'confirming' | 'finished'>().notNull(),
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
