import type { CardInstance, GameLog, OmenId, RoomSettings, Seat, ShownCard } from '@skill-mahjong/shared'
import type { DeckState } from './deck.ts'

export interface GameContext {
  now: number
  random: () => number
  id: () => string
}

// 一局的全部状态：牌堆、各人手牌、弃牌、天象、摆在面前的牌和公开记录。
// 不跟踪回合、不结算技能，规则由大家线下判断。
export interface GameState extends DeckState {
  id: string
  catalogVersion: string
  settings: RoomSettings
  omen: OmenId | null
  logs: GameLog[]
  placed: { id: string; card: CardInstance; seat: Seat; by: Seat }[]
  lastShown: ShownCard | null
}

const seatNames = ['东', '南', '西', '北'] as const
export const seatName = (seat: Seat) => seatNames[seat] + '家'

// 只保存最近的记录：一局打久了也不会越存越多
export const STORED_LOGS = 200
// 每次同步只发最近这些条，省流量也省手机重画
export const VISIBLE_LOGS = 30

export function writeLog(game: GameState, ctx: GameContext, message: string) {
  game.logs.push({ id: ctx.id(), at: ctx.now, text: message })
  if (game.logs.length > STORED_LOGS) game.logs.splice(0, game.logs.length - STORED_LOGS)
}

export function takeRandomCard(game: GameState, from: Seat, random: () => number): CardInstance | null {
  const hand = game.hands[from]!
  if (!hand.length) return null
  return hand.splice(Math.floor(random() * hand.length), 1)[0]!
}
