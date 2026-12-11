import { z } from 'zod'

export const seats = [0, 1, 2, 3] as const
export const seatSchema = z.union(seats.map((seat) => z.literal(seat)))
export type Seat = (typeof seats)[number]

export const skillIdSchema = z.string().regex(/^(?:0[1-9]|[12][0-9]|3[0-8])$/)
const identifier = z.string().min(1).max(120)
const cardReference = { cardInstanceId: identifier }
const tile = z.string().regex(/^(?:[1-9][万筒条]|[东南西北中发白])$/)
const suit = z.enum(['万', '筒', '条'])

export const omenIds = [
  'blood_moon', 'harvest', 'famine', 'storm', 'reverse', 'shuffle_seats',
  'mirror', 'carnival', 'silence', 'rush', 'mercy', 'greed',
] as const
export const omenIdSchema = z.enum(omenIds)
export type OmenId = z.infer<typeof omenIdSchema>

export const poolSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('classic') }),
  z.strictObject({ mode: z.literal('chaos') }),
  z.strictObject({
    mode: z.literal('custom'),
    copies: z.record(skillIdSchema, z.number().int().min(0).max(20)),
  }),
])

// full：App 当裁判，跟踪回合、反制和结算；simple：只发牌、摸牌、出牌，规则由大家线下判断
export const gameModes = ['full', 'simple'] as const
export type GameMode = typeof gameModes[number]

export const roomSettingsSchema = z.strictObject({
  mode: z.enum(gameModes).default('full'),
  pool: poolSchema,
  initialCards: z.number().int().min(0).max(10),
  handLimit: z.number().int().min(1).max(20),
  counterSeconds: z.number().int().min(1).max(60),
  // 0 表示不限次数
  activeLimit: z.number().int().min(0).max(10),
  kongBonus: z.number().int().min(0).max(4),
  // 被碰、被杠的玩家补牌数
  claimBonus: z.number().int().min(0).max(4).default(1),
  bonusEveryRounds: z.number().int().min(0).max(20),
  // 每局开局随机翻一张天象牌
  omens: z.boolean().default(true),
  // 房主指定的天象；不填则随机
  fixedOmen: omenIdSchema.optional(),
}).refine((settings) => settings.initialCards <= settings.handLimit, {
  message: '初始技能牌数不能超过持有上限',
  path: ['initialCards'],
})

export type PoolConfig = z.infer<typeof poolSchema>
export type RoomSettings = z.infer<typeof roomSettingsSchema>
export const defaultSettings: RoomSettings = {
  mode: 'simple',
  pool: { mode: 'classic' },
  initialCards: 2,
  handLimit: 4,
  counterSeconds: 6,
  activeLimit: 0,
  kongBonus: 1,
  claimBonus: 1,
  bonusEveryRounds: 0,
  omens: true,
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
  suit: suit.optional(),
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
    claimed: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.literal('awardKong'), seat: seatSchema, ordinal: z.number().int().min(1).max(4).optional(),
  }),
  z.strictObject({ type: z.literal('completeRound') }),
  z.strictObject({ type: z.literal('keepCard'), ...cardReference }),
  z.strictObject({ type: z.literal('triggerCurse'), effectId: identifier, seat: seatSchema }),
  z.strictObject({ type: z.literal('end'), winner: seatSchema.optional(), dealtIn: seatSchema.optional() }),
  // 简单模式：公开打出、交给别人、从别人手里抽、摆到某人面前、收走面前的牌
  z.strictObject({ type: z.literal('show'), ...cardReference, target: seatSchema.optional() }),
  z.strictObject({ type: z.literal('give'), ...cardReference, seat: seatSchema }),
  z.strictObject({ type: z.literal('take'), seat: seatSchema }),
  z.strictObject({ type: z.literal('place'), ...cardReference, seat: seatSchema }),
  z.strictObject({ type: z.literal('unplace'), placedId: identifier }),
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
  tile?: string
  suit?: string
  keepCardId?: string
}

export interface CounterOption {
  cardInstanceId: string
  validTargets: Seat[]
}

export interface ChainLinkView {
  seat: Seat
  skillId: string
  target?: Seat
}


export interface GameResult {
  winner: Seat | null
  dealtIn: Seat | null
  coWinners: Seat[]
  coLosers: Seat[]
  nextBonus: number[]
  kept: (string | null)[]
}

export interface PendingView {
  id: string
  deadline: number
  actor: Seat
  skillId: string
  effectiveSkillId: string
  targets: Seat[]
  options: PlayOptions
  chain: ChainLinkView[]
  effectiveActor: Seat
  effectiveTargets: Seat[]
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

// 简单模式里摆在某人面前的牌
export interface PlacedCard {
  id: string
  skillId: string
  seat: Seat
  by: Seat
}

// 简单模式里最近一次公开打出的牌，用来在全桌弹出
export interface ShownCard {
  id: string
  skillId: string
  seat: Seat
  target: Seat | null
}

export interface GameView {
  id: string
  mode: GameMode
  status: GameStatus
  currentSeat: Seat
  direction: Direction
  turn: number
  rounds: number
  deckCount: number
  discardCount: number
  hand: CardInstance[]
  drawCredits: number
  activeUsed: number
  mustDiscard: boolean
  canCompleteRound: boolean
  lastSkillId: string | null
  pending: PendingView | null
  confirmation: ConfirmationView | null
  effects: ActiveEffect[]
  logs: GameLog[]
  winner: Seat | null
  // 按顺时针排列的实际座次（换座、换防会改变它）
  order: Seat[]
  omen: OmenId | null
  handLimit: number
  activeLimit: number
  result: GameResult | null
  revealedHands: CardInstance[][] | null
  placed: PlacedCard[]
  lastShown: ShownCard | null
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
