import { getCard } from '@skill-mahjong/cards'
import type {
  ActiveEffect, CardInstance, ConfirmationView, Direction, GameLog, GameResult, GameStatus,
  OmenId, PlayOptions, RoomSettings, Seat, ShownCard,
} from '@skill-mahjong/shared'
import type { DeckState } from './deck.ts'

export interface GameContext {
  now: number
  random: () => number
  id: () => string
}

export interface DeclaredSkill {
  card: CardInstance
  effectiveSkillId: string
  actor: Seat
  targets: Seat[]
  options: PlayOptions
}

export type LinkKind = 'protect' | 'redirect' | 'reflect' | 'cancel'

export interface ChainLink {
  seat: Seat
  card: CardInstance
  kind: LinkKind
  target?: Seat
}

// 一张技能牌声明后进入反制窗口。反制牌不限层数，按"后出先结算"处理。
export interface PendingSkill extends DeclaredSkill {
  id: string
  deadline: number
  chain: ChainLink[]
  passed: Seat[]
}

export type EffectTrigger =
  | 'target_discard' // 目标下次出牌后结束
  | 'target_end' // 目标下个回合结束时结束
  | 'source_start' // 施放者下个回合开始时结束
  | 'skip' // 目标跳过 remaining 次正常回合
  | 'wild' // 万能牌，玩家报告后结束
  | 'game_end' // 持续到本局结束
  | 'turns' // 持续 remaining 个回合
  | 'bomb' // 定时炸弹，每回合传给下家
  | 'taunt' // 目标下次使用技能后结束
  | 'prophecy' // 施放者 remaining 个自己的回合后结束

export interface StoredEffect extends ActiveEffect {
  trigger: EffectTrigger
  createdTurn: number
}

export interface GameConfirmation extends ConfirmationView {
  skill: DeclaredSkill
}

// 上一局留给下一局的东西：开局额外张数与"留一手"保留的技能。
export interface Carryover {
  nextBonus: readonly number[]
  kept: readonly (string | null)[]
}

export interface GameState extends DeckState {
  id: string
  catalogVersion: string
  // 已叠加天象修改后的本局实际设置
  settings: RoomSettings
  omen: OmenId | null
  order: Seat[]
  status: GameStatus
  currentSeat: Seat
  direction: Direction
  turn: number
  rounds: number
  completedTurns: number
  lastRoundTurn: number
  kongEvents: string[]
  drawCredits: number[]
  discardDue: number[]
  activeUsed: number
  lastSkillId: string | null
  pending: PendingSkill | null
  confirmation: GameConfirmation | null
  queue: DeclaredSkill[]
  effects: StoredEffect[]
  extraTurn: Seat | null
  logs: GameLog[]
  winner: Seat | null
  result: GameResult | null
  // 简单模式：摆在某人面前的牌、最近一次公开打出的牌
  placed: { id: string; card: CardInstance; seat: Seat; by: Seat }[]
  lastShown: ShownCard | null
}

const seatNames = ['东', '南', '西', '北'] as const
export const seatName = (seat: Seat) => seatNames[seat] + '家'

export function stepSeat(game: Pick<GameState, 'order'>, seat: Seat, direction: Direction) {
  const position = game.order.indexOf(seat)
  return game.order[(position + direction + 4) % 4]!
}

export function keyOf(skillId: string): string {
  const card = getCard(skillId)
  if (!card) throw new Error(`Unknown skill ${skillId}`)
  return card.effectKey
}

export function writeLog(game: GameState, ctx: GameContext, message: string) {
  game.logs.push({ id: ctx.id(), at: ctx.now, turn: game.turn, text: message })
}

export function mustDiscard(game: GameState, seat: Seat) {
  return game.discardDue[seat]! > 0 && game.hands[seat]!.length > 0
}

export function effectsOf(game: GameState, effectKey: string) {
  return game.effects.filter((effect) => keyOf(effect.skillId) === effectKey)
}

export function blocksSkills(game: GameState, seat: Seat) {
  return game.effects.some((effect) =>
    ['silence-player', 'silence-opponents'].includes(keyOf(effect.skillId)) && effect.targets.includes(seat))
}

export function blocksActive(game: GameState, seat: Seat) {
  return effectsOf(game, 'save-for-next').some((effect) => effect.source === seat)
}

export function takeRandomCard(game: GameState, from: Seat, random: () => number): CardInstance | null {
  const hand = game.hands[from]!
  if (!hand.length) return null
  return hand.splice(Math.floor(random() * hand.length), 1)[0]!
}
