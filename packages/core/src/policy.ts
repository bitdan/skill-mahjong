import { getCard } from '@skill-mahjong/cards'
import { seats } from '@skill-mahjong/shared'
import type { CardInstance, CounterOption, PlayOptions, Seat } from '@skill-mahjong/shared'
import { requireRule } from './errors.ts'
import { blocksSkills, hasOverflow, stepSeat } from './model.ts'
import type { CounterAction, DeclaredSkill, GameState } from './model.ts'

type TargetRule = 'none' | 'self' | 'any' | 'opponent' | 'pair' | 'others' | 'all' | 'current'
type Timing = 'before_draw' | 'after_draw' | 'other_draw' | 'replay'

interface SkillPolicy {
  target: TargetRule
  timing?: Timing
  tile?: boolean
  amount?: boolean
  split?: boolean
  reflect?: boolean
  redirect?: boolean
}

const policies: Readonly<Record<string, SkillPolicy>> = {
  '01': { target: 'opponent', reflect: true, redirect: true },
  '02': { target: 'self', timing: 'before_draw' },
  '03': { target: 'opponent', reflect: true, redirect: true },
  '04': { target: 'self', timing: 'before_draw' },
  '05': { target: 'current', timing: 'other_draw' },
  '06': { target: 'opponent', reflect: true, redirect: true },
  '07': { target: 'all', split: true, tile: true },
  '08': { target: 'others', split: true },
  '09': { target: 'opponent', reflect: true, redirect: true },
  '10': { target: 'self' },
  '11': { target: 'opponent', timing: 'before_draw', reflect: true, redirect: true },
  '12': { target: 'self' },
  '13': { target: 'pair' },
  '14': { target: 'self' },
  '15': { target: 'opponent', redirect: true },
  '16': { target: 'self', amount: true },
  '17': { target: 'any', reflect: true, redirect: true },
  '18': { target: 'any', reflect: true, redirect: true },
  '19': { target: 'none', timing: 'before_draw' },
  '20': { target: 'any', reflect: true, redirect: true },
  '21': { target: 'others', split: true },
  '22': { target: 'any', reflect: true, redirect: true },
  '23': { target: 'none' },
  '24': { target: 'opponent', tile: true, reflect: true, redirect: true },
  '33': { target: 'all', timing: 'before_draw' },
  '34': { target: 'all', split: true },
  '35': { target: 'all' },
  '36': { target: 'none', timing: 'replay' },
  '38': { target: 'self' },
  '39': { target: 'others', split: true },
}

const handOfGod: Readonly<Record<NonNullable<PlayOptions['choice']>, SkillPolicy>> = {
  wild_win: { target: 'self' },
  banish: { target: 'any' },
  exchange: { target: 'opponent' },
}

export const insertableSkillIds = ['01', '03', '06', '07', '17', '21', '22'] as const
const insertable = new Set<string>(insertableSkillIds)

export function policyFor(skill: DeclaredSkill): SkillPolicy {
  if (skill.effectiveSkillId === '40') return handOfGod[skill.options.choice!]
  return policies[skill.effectiveSkillId]!
}

function validateTiming(game: GameState, actor: Seat, timing: Timing, inserted: boolean) {
  if (timing === 'other_draw') {
    requireRule(game.currentSeat !== actor && game.phase === 'before_draw',
      'WRONG_PHASE', '请在另一位玩家摸牌前使用这张技能牌')
    return
  }
  if (timing === 'replay') {
    requireRule(game.phase === 'before_draw' && game.replaySeat !== null,
      'WRONG_PHASE', '只有房主已确认上一回合可回溯，且本回合尚未摸牌时才能使用')
    return
  }
  requireRule((game.currentSeat === actor || inserted) && game.phase === timing,
    'WRONG_PHASE', timing === 'before_draw' ? '请在自己的回合摸牌前使用' : '请在自己摸牌后、出牌前使用')
}

function readTargets(rule: TargetRule, game: GameState, actor: Seat, provided: Seat[]): Seat[] {
  if (rule === 'current' && provided.length === 0) return [game.currentSeat]
  if (rule === 'current') {
    requireRule(provided.length === 1 && provided[0] === game.currentSeat,
      'INVALID_TARGET', '顺风耳的目标必须是即将摸牌的玩家')
    return provided
  }
  if (rule === 'opponent' || rule === 'any' || rule === 'pair') {
    const count = rule === 'pair' ? 2 : 1
    requireRule(provided.length === count && new Set(provided).size === count
      && provided.every((seat) => seats.includes(seat)) && (rule !== 'opponent' || provided[0] !== actor),
    'INVALID_TARGET', rule === 'pair' ? '请选择两名不同的玩家' : '请选择一名符合条件的玩家')
    return provided
  }
  requireRule(provided.length === 0, 'INVALID_TARGET', '这张牌无需指定目标')
  if (rule === 'all') return [...seats]
  if (rule === 'others') return seats.filter((seat) => seat !== actor)
  if (rule === 'self') return [actor]
  return []
}

export function declareSkill(
  game: GameState,
  actor: Seat,
  card: CardInstance,
  options: PlayOptions,
  inserted = false,
): DeclaredSkill {
  requireRule(!blocksSkills(game, actor), 'SKILLS_BLOCKED', '你当前不能使用技能')
  requireRule(inserted || !hasOverflow(game, actor), 'HAND_OVER_LIMIT', '请先将技能牌弃至持有上限')
  requireRule(options.conditionsConfirmed, 'CONDITIONS_UNCONFIRMED', '请先确认线下条件满足')
  const definition = getCard(card.skillId)
  requireRule(definition && definition.type !== 'response', 'WRONG_CARD_TYPE', '这张牌只能用于反制')
  let effectiveSkillId = card.skillId
  if (card.skillId === '32') {
    requireRule(game.currentSeat === actor, 'WRONG_PHASE', '复读机只能在自己的回合使用')
    requireRule(game.lastSkillId && !['32', '38'].includes(game.lastSkillId),
      'NO_COPYABLE_SKILL', '当前没有可复制的技能')
    effectiveSkillId = game.lastSkillId
  }
  requireRule(!inserted || insertable.has(effectiveSkillId), 'INVALID_PREEMPT', '此技能不能用于先发制人')
  const policy = effectiveSkillId === '40'
    ? options.choice && handOfGod[options.choice]
    : policies[effectiveSkillId]
  requireRule(policy, 'INVALID_CHOICE', '请选择有效的技能选项')
  requireRule(Boolean(options.choice) === (effectiveSkillId === '40'), 'INVALID_CHOICE', '此时无需选择选项')
  requireRule(Boolean(options.tile) === Boolean(policy.tile), 'INVALID_CHOICE',
    policy.tile ? '请选择一种麻将牌' : '此技能无需指定麻将牌')
  requireRule(Boolean(options.amount) === Boolean(policy.amount), 'INVALID_CHOICE',
    policy.amount ? '请选择要换的牌数' : '此技能无需指定数量')
  validateTiming(game, actor, policy.timing ?? 'after_draw', inserted)
  if (effectiveSkillId === '38' || effectiveSkillId === '40') {
    requireRule(game.drewTile, 'WRONG_PHASE', '这张牌须在实际摸牌后、出牌前使用')
  }
  const targets = readTargets(policy.target, game, actor, options.targets ?? [])
  return { actor, card, effectiveSkillId, targets, options }
}

export function isStillLegal(game: GameState, skill: DeclaredSkill) {
  if (blocksSkills(game, skill.actor)) return false
  if (skill.effectiveSkillId === '36') return game.phase === 'before_draw' && game.replaySeat !== null
  return true
}

function redirectTargets(policy: SkillPolicy, skill: DeclaredSkill, seat: Seat, counterId: string): Seat[] {
  if (!policy.redirect || skill.targets.length !== 1) return []
  const destination = seats.filter((other) => other !== skill.actor && !skill.targets.includes(other))
  if (counterId === '30') return destination.filter((other) => other === stepSeat(seat, 1))
  return destination
}

export function counterOptions(game: GameState, skill: DeclaredSkill, seat: Seat): CounterOption[] {
  if (seat === skill.actor || blocksSkills(game, seat)) return []
  const policy = policyFor(skill)
  const targeted = skill.targets.includes(seat)
  const singleTarget = skill.targets.length === 1 && targeted
  return game.hands[seat]!.flatMap((card) => {
    const opt = { cardInstanceId: card.instanceId, validTargets: [] as Seat[], insert: false }
    switch (card.skillId) {
      case '25': return targeted ? [opt] : []
      case '26': return singleTarget && policy.reflect ? [opt] : []
      case '27':
      case '30':
      case '28':
        if (card.skillId !== '28' && !singleTarget) return []
        opt.validTargets = redirectTargets(policy, skill, seat, card.skillId)
        return opt.validTargets.length ? [opt] : []
      case '29':
      case '37': return [opt]
      case '31': {
        const decisiveWin = skill.effectiveSkillId === '38'
          || (skill.effectiveSkillId === '40' && skill.options.choice === 'wild_win')
        const canInsert = game.phase === 'after_draw' && !decisiveWin
          && game.hands[seat]!.some((item) => insertable.has(item.skillId))
        return canInsert ? [{ ...opt, insert: true }] : []
      }
      default: return []
    }
  })
}

export function validateCounter(game: GameState, skill: DeclaredSkill, seat: Seat, action: CounterAction) {
  const option = counterOptions(game, skill, seat).find((item) => item.cardInstanceId === action.cardInstanceId)
  requireRule(option, 'INELIGIBLE_COUNTER', '这张牌不能反制当前技能')
  const card = game.hands[seat]!.find((item) => item.instanceId === action.cardInstanceId)!
  if (card.skillId === '27' || card.skillId === '28') {
    requireRule(action.target !== undefined && option.validTargets.includes(action.target),
      'INVALID_TARGET', '请选择一名符合条件的新目标')
  } else {
    requireRule(action.target === undefined, 'INVALID_TARGET', '这张反制牌无需指定目标')
  }
  if (card.skillId === '37') {
    requireRule(action.conditionsConfirmed, 'CONDITIONS_UNCONFIRMED', '请确认三名玩家各能弃一张并补摸一张')
  }
  if (option.insert) {
    requireRule(action.insert, 'INVALID_PREEMPT', '请选择要抢先使用的技能牌')
    const insert = game.hands[seat]!.find((item) => item.instanceId === action.insert?.cardInstanceId)
    requireRule(insert && insertable.has(insert.skillId), 'INVALID_PREEMPT', '这张技能牌不能抢先使用')
    return { card, insert: declareSkill(game, seat, insert, action.insert.options, true), option }
  }
  requireRule(!action.insert, 'INVALID_PREEMPT', '这张反制牌不能抢先插入另一张技能')
  return { card, insert: null, option }
}
