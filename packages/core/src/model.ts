import type {
  ActiveEffect, CardInstance, ConfirmationView, Direction, GameAction, GameLog, GameStatus,
  Phase, PlayOptions, RoomSettings, Seat,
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

export type CounterAction = Extract<GameAction, { type: 'counter' }>
type ResponseAction = Extract<GameAction, { type: 'counter' | 'pass' }>

export interface PendingSkill extends DeclaredSkill {
  id: string
  deadline: number
  eligible: Seat[]
  responses: Partial<Record<Seat, ResponseAction>>
}

type EffectTrigger = 'target_discard' | 'target_end' | 'source_start' | 'global_discard'
  | 'skip' | 'wild' | 'game_end'

export interface StoredEffect extends ActiveEffect {
  trigger: EffectTrigger
  createdTurn: number
}

export interface GameConfirmation extends ConfirmationView {
  skill: DeclaredSkill
  resume: DeclaredSkill | null
}

export interface GameState extends DeckState {
  id: string
  catalogVersion: string
  settings: RoomSettings
  status: GameStatus
  currentSeat: Seat
  direction: Direction
  phase: Phase
  drewTile: boolean
  turn: number
  rounds: number
  completedTurns: number
  lastRoundTurn: number
  claimedTurn: boolean
  turnHasEvents: boolean
  replaySeat: Seat | null
  kongEvents: string[]
  drawCredits: number[]
  activeUsed: number
  offTurnUsed: Seat[]
  lastSkillId: string | null
  pending: PendingSkill | null
  confirmation: GameConfirmation | null
  effects: StoredEffect[]
  logs: GameLog[]
  winner: Seat | null
}

const seatNames = ['东', '南', '西', '北'] as const
export const seatName = (seat: Seat) => seatNames[seat] + '家'
export const stepSeat = (seat: Seat, direction: Direction) => ((seat + direction + 4) % 4) as Seat

export function writeLog(game: GameState, ctx: GameContext, message: string) {
  game.logs.push({ id: ctx.id(), at: ctx.now, turn: game.turn, text: message })
}

export function hasOverflow(game: GameState, actor: Seat) {
  return game.hands[actor]!.length > game.settings.handLimit
}

export function blocksSkills(game: GameState, actor: Seat) {
  return game.effects.some((effect) =>
    (effect.skillId === '17' || effect.skillId === '21') && effect.targets.includes(actor))
}
