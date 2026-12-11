import { z } from 'zod'

export const seats = [0, 1, 2, 3] as const
export const seatSchema = z.union(seats.map((seat) => z.literal(seat)))
export type Seat = (typeof seats)[number]

export const skillIdSchema = z.string().regex(/^(?:0[1-9]|[12][0-9]|3[0-8])$/)
const identifier = z.string().min(1).max(120)
const cardReference = { cardInstanceId: identifier }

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

// App 只当发牌员和牌桌：发牌、摸牌、公开出牌，规则由大家线下判断。
// 用 z.object 而不是 strictObject：老房间存着的多余设置字段会被丢掉，不会让房间失效
export const roomSettingsSchema = z.object({
  pool: poolSchema,
  initialCards: z.number().int().min(0).max(10),
  // 每局开局随机翻一张天象牌
  omens: z.boolean().default(true),
  // 房主指定的天象；不填则随机
  fixedOmen: omenIdSchema.optional(),
})

export type PoolConfig = z.infer<typeof poolSchema>
export type RoomSettings = z.infer<typeof roomSettingsSchema>
export const defaultSettings: RoomSettings = {
  pool: { mode: 'classic' },
  initialCards: 2,
  omens: true,
}

const nickname = z.string().trim().min(1).max(20).regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const createRoomSchema = z.strictObject({
  nickname,
  settings: roomSettingsSchema.optional(),
  seat: seatSchema.optional(),
})
export const joinRoomSchema = z.strictObject({ nickname, seat: seatSchema.optional() })

const gameActions = [
  z.strictObject({ type: z.literal('draw') }),
  z.strictObject({ type: z.literal('discard'), ...cardReference }),
  // 公开打出、交给别人、从别人手里抽、摆到某人面前、收走面前的牌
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
  // 房间成员：离开、请离、转让房主、解散
  z.strictObject({ type: z.literal('leave') }),
  z.strictObject({ type: z.literal('kick'), seat: seatSchema }),
  z.strictObject({ type: z.literal('transferHost'), seat: seatSchema }),
  z.strictObject({ type: z.literal('dissolve') }),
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

export interface CardInstance {
  instanceId: string
  skillId: string
}

export interface GameLog {
  id: string
  text: string
  at: number
}

// 摆在某人面前的牌
export interface PlacedCard {
  id: string
  skillId: string
  seat: Seat
  by: Seat
}

// 最近一次公开打出的牌，用来在全桌弹出
export interface ShownCard {
  id: string
  skillId: string
  seat: Seat
  target: Seat | null
}

export interface GameView {
  id: string
  deckCount: number
  discardCount: number
  hand: CardInstance[]
  logs: GameLog[]
  omen: OmenId | null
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

// 座位被请离或房间关闭时，服务器发给这台设备的通知；收到后设备忘掉这个房间
export interface RoomRemoval {
  code: string
  reason: 'left' | 'kicked' | 'closed'
  message: string
}

export type SnapshotAck =
  | { ok: true; snapshot: RoomSnapshot }
  | { ok: false; code: string; message: string; snapshot?: RoomSnapshot }

export interface RoomAdmission {
  roomCode: string
  token: string
  snapshot: RoomSnapshot
}
