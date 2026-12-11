import { z } from 'zod'

export const seats = [0, 1, 2, 3] as const
export const seatSchema = z.union(seats.map((seat) => z.literal(seat)))
export type Seat = (typeof seats)[number]

export const skillIdSchema = z.string().regex(/^(?:0[1-9]|[1-3][0-9]|40)$/)
const identifier = z.string().min(1).max(120)
const cardReference = { cardInstanceId: identifier }
const tile = z.string().regex(/^(?:[1-9][万筒条]|[东南西北中发白])$/)

export const poolSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('classic') }),
  z.strictObject({ mode: z.literal('chaos') }),
  z.strictObject({
    mode: z.literal('custom'),
    copies: z.record(skillIdSchema, z.number().int().min(0).max(20)),
  }),
])

export const roomSettingsSchema = z.strictObject({
  pool: poolSchema,
  initialCards: z.number().int().min(0).max(10),
  handLimit: z.number().int().min(1).max(20),
  counterSeconds: z.number().int().min(1).max(60),
  activeLimit: z.number().int().min(1).max(4),
  kongBonus: z.number().int().min(0).max(4),
  bonusEveryRounds: z.number().int().min(0).max(20),
}).refine((settings) => settings.initialCards <= settings.handLimit, {
  message: '初始技能牌数不能超过持有上限',
  path: ['initialCards'],
})

export type PoolConfig = z.infer<typeof poolSchema>
export type RoomSettings = z.infer<typeof roomSettingsSchema>
export const defaultSettings: RoomSettings = {
  pool: { mode: 'classic' },
  initialCards: 2,
  handLimit: 4,
  counterSeconds: 10,
  activeLimit: 1,
  kongBonus: 1,
  bonusEveryRounds: 4,
}

const nickname = z.string().trim().min(1).max(20).regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const createRoomSchema = z.strictObject({
  nickname,
  settings: roomSettingsSchema.optional(),
  seat: seatSchema.optional(),
})
export const joinRoomSchema = z.strictObject({ nickname, seat: seatSchema.optional() })

export const playOptionsSchema = z.strictObject({
  targets: z.array(seatSchema).max(3).optional(),
  tile: tile.optional(),
  choice: z.enum(['wild_win', 'banish', 'exchange']).optional(),
  amount: z.number().int().min(1).max(3).optional(),
  conditionsConfirmed: z.boolean(),
})
export type PlayOptions = z.infer<typeof playOptionsSchema>

const gameActions = [
  z.strictObject({ type: z.literal('draw') }),
  z.strictObject({ type: z.literal('discard'), ...cardReference }),
  z.strictObject({ type: z.literal('play'), ...cardReference, options: playOptionsSchema }),
  z.strictObject({
    type: z.literal('counter'), pendingId: identifier, ...cardReference,
    target: seatSchema.optional(),
    insert: z.strictObject({ ...cardReference, options: playOptionsSchema }).optional(),
    conditionsConfirmed: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal('pass'), pendingId: identifier }),
  z.strictObject({
    type: z.literal('confirm'), confirmationId: identifier,
    approved: z.boolean().optional(), clearWild: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal('resolveDispute'), confirmationId: identifier }),
  z.strictObject({ type: z.literal('expireWild'), effectId: identifier.optional() }),
  z.strictObject({
    type: z.literal('advance'), nextSeat: seatSchema.optional(),
    claimed: z.boolean().optional(), replacementDraw: z.boolean().optional(), replayable: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.literal('awardKong'), seat: seatSchema, ordinal: z.number().int().min(1).max(4).optional(),
  }),
  z.strictObject({ type: z.literal('completeRound') }),
  z.strictObject({ type: z.literal('end'), winner: seatSchema.optional() }),
] as const

export const gameActionSchema = z.discriminatedUnion('type', gameActions)
export const roomActionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('configure'), settings: roomSettingsSchema }),
  z.strictObject({ type: z.literal('start') }),
  z.strictObject({ type: z.literal('restart') }),
  ...gameActions,
])
export const commandSchema = z.strictObject({
  actionId: identifier,
  gameId: identifier.nullable(),
  revision: z.number().int().min(0),
  action: roomActionSchema,
})

export type Command = z.infer<typeof commandSchema>
export type RoomAction = z.infer<typeof roomActionSchema>
export type GameAction = z.infer<typeof gameActionSchema>

export type Phase = 'before_draw' | 'after_draw' | 'after_discard'
export type GameStatus = 'playing' | 'countering' | 'confirming' | 'finished'
export type Direction = 1 | -1

export interface CardInstance {
  instanceId: string
  skillId: string
}

export interface GameLog {
  id: string
  text: string
  turn: number
  at: number
}

export interface ActiveEffect {
  id: string
  skillId: string
  source: Seat
  targets: Seat[]
  description: string
  remaining?: number
}

export interface CounterOption {
  cardInstanceId: string
  validTargets: Seat[]
  insert: boolean
}

export interface PendingView {
  id: string
  deadline: number
  actor: Seat
  skillId: string
  effectiveSkillId: string
  targets: Seat[]
  options: PlayOptions
  myResponded: boolean
  counters: CounterOption[]
}

export interface ConfirmationView {
  id: string
  kind: 'effect' | 'win' | 'recheck' | 'dispute'
  actor: Seat
  instruction: string
  remainingSeats: Seat[]
}

export interface GameView {
  id: string
  status: GameStatus
  currentSeat: Seat
  direction: Direction
  phase: Phase
  drewTile: boolean
  turn: number
  rounds: number
  deckCount: number
  discardCount: number
  hand: CardInstance[]
  drawCredits: number
  activeUsed: number
  mustDiscard: boolean
  canCompleteRound: boolean
  canReplay: boolean
  lastSkillId: string | null
  pending: PendingView | null
  confirmation: ConfirmationView | null
  effects: ActiveEffect[]
  logs: GameLog[]
  winner: Seat | null
}

export interface RoomSnapshot {
  code: string
  revision: number
  serverNow: number
  selfSeat: Seat
  hostSeat: Seat
  settings: RoomSettings
  players: { seat: Seat; nickname: string; cardCount: number; connected: boolean }[]
  game: GameView | null
}

export type SnapshotAck =
  | { ok: true; snapshot: RoomSnapshot }
  | { ok: false; code: string; message: string; snapshot?: RoomSnapshot }

export interface RoomAdmission {
  roomCode: string
  token: string
  snapshot: RoomSnapshot
}
