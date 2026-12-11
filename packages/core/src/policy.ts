import { getCard } from '@skill-mahjong/cards'
import { seats } from '@skill-mahjong/shared'
import type { CardInstance, CounterOption, GameAction, PlayOptions, Seat } from '@skill-mahjong/shared'
import { requireRule } from './errors.ts'
import { blocksActive, blocksSkills, effectsOf, keyOf, mustDiscard } from './model.ts'
import type { ChainLink, DeclaredSkill, GameState, LinkKind, PendingSkill } from './model.ts'

type TargetRule = 'none' | 'self' | 'any' | 'opponent' | 'others' | 'all'
type Timing = 'before_draw' | 'after_draw' | 'anytime'

interface SkillPolicy {
  target: TargetRule
  timing?: Timing
  tile?: boolean
  suit?: boolean
  amount?: boolean
  // 多目标技能：护身符只免疫自己那份
  split?: boolean
  reflect?: boolean
  redirect?: boolean
  // 只改变牌桌状态、无需线下逐人确认的技能
  instant?: boolean
}

const single = { reflect: true, redirect: true } as const

const policies: Readonly<Record<string, SkillPolicy>> = {
  'peek-concealed-tiles': { target: 'opponent', ...single, instant: true },
  'choose-wall-draw': { target: 'self', timing: 'before_draw', instant: true },
  'reveal-concealed-hand': { target: 'opponent', ...single, instant: true },
  'reveal-ready-hand': { target: 'opponent', ...single, instant: true },
  'expose-opponent-tiles': { target: 'others', split: true, instant: true },
  'replace-concealed-tiles': { target: 'self', amount: true },
  'take-random-tile': { target: 'opponent', ...single },
  'make-wildcard': { target: 'self' },
  'retrieve-discard': { target: 'self' },
  'pass-random-tile': { target: 'all' },
  'exchange-concealed-hands': { target: 'opponent', timing: 'before_draw', ...single },
  'rotate-concealed-hands': { target: 'all', timing: 'before_draw' },
  'make-two-wildcards': { target: 'self' },
  'silence-player': { target: 'any', ...single, instant: true },
  'choose-blind-discard': { target: 'opponent', ...single, instant: true },
  'skip-next-turn': { target: 'any', ...single, instant: true },
  'taunt-player': { target: 'opponent', ...single, instant: true },
  'seal-suit': { target: 'none', suit: true, instant: true },
  'swap-seats': { target: 'opponent', redirect: true },
  'reverse-turn-order': { target: 'none', timing: 'before_draw', instant: true },
  'silence-opponents': { target: 'others', split: true, instant: true },
  'take-extra-turn': { target: 'none', instant: true },
  'drain-on-claim': { target: 'self', instant: true },
  'curse-tile': { target: 'none', tile: true, instant: true },
  'time-bomb': { target: 'opponent', ...single, instant: true },
  'mirror-skills': { target: 'self', instant: true },
  'copy-last-skill': { target: 'none' },
  'transfer-deal-in': { target: 'opponent', timing: 'anytime', ...single, instant: true },
  'form-alliance': { target: 'opponent', redirect: true, instant: true },
  'prophecy-win': { target: 'self', instant: true },
  'save-for-next': { target: 'self', instant: true },
  'predict-winner': { target: 'any', timing: 'anytime', instant: true },
  'keep-one-card': { target: 'self', instant: true },
  'cancel-and-redraw': { target: 'others' },
}

const counterKinds: Readonly<Record<string, LinkKind>> = {
  'protect-target': 'protect',
  'redirect-skill': 'redirect',
  'reflect-skill': 'reflect',
  'cancel-skill': 'cancel',
  'cancel-and-redraw': 'cancel',
}

export function policyFor(skillId: string): SkillPolicy {
  const policy = policies[keyOf(skillId)]
  if (!policy) throw new Error(`No policy for skill ${skillId}`)
  return policy
}

export const isInstant = (skillId: string) => Boolean(policyFor(skillId).instant)

export function counterKind(skillId: string): LinkKind | undefined {
  return counterKinds[keyOf(skillId)]
}

function validateTiming(game: GameState, actor: Seat, timing: Timing) {
  if (timing === 'anytime') return
  // 摸牌前/出牌前只写在卡面上，由玩家线下自觉遵守；App 只检查是不是自己的回合。
  requireRule(game.currentSeat === actor, 'WRONG_PHASE', '请在自己的回合使用')
}

function readTargets(rule: TargetRule, actor: Seat, provided: Seat[]): Seat[] {
  if (rule === 'opponent' || rule === 'any') {
    requireRule(provided.length === 1 && seats.includes(provided[0]!) && (rule === 'any' || provided[0] !== actor),
      'INVALID_TARGET', '请选择一名符合条件的玩家')
    return provided
  }
  requireRule(provided.length === 0, 'INVALID_TARGET', '这张牌无需指定目标')
  if (rule === 'all') return [...seats]
  if (rule === 'others') return seats.filter((seat) => seat !== actor)
  if (rule === 'self') return [actor]
  return []
}

export function copyableSkill(game: GameState) {
  const last = game.lastSkillId
  if (!last) return null
  const card = getCard(last)
  return card && card.type !== 'response' && card.effectKey !== 'copy-last-skill' ? last : null
}

export function declareSkill(game: GameState, actor: Seat, card: CardInstance, options: PlayOptions): DeclaredSkill {
  requireRule(!blocksSkills(game, actor), 'SKILLS_BLOCKED', '你当前不能使用技能')
  requireRule(!mustDiscard(game, actor), 'HAND_OVER_LIMIT', '请先弃掉一张技能牌，回到持有上限')
  requireRule(options.conditionsConfirmed, 'CONDITIONS_UNCONFIRMED', '请先确认线下条件满足')
  const definition = getCard(card.skillId)
  requireRule(definition && definition.type !== 'response', 'WRONG_CARD_TYPE', '这张牌只能用于反制')
  let effectiveSkillId = card.skillId
  if (definition.effectKey === 'copy-last-skill') {
    const copied = copyableSkill(game)
    requireRule(copied, 'NO_COPYABLE_SKILL', '当前没有可复制的技能')
    effectiveSkillId = copied
  }
  const policy = policyFor(effectiveSkillId)
  const timing = policy.timing ?? 'after_draw'
  // 复读机本身只能在自己回合使用
  validateTiming(game, actor, definition.effectKey === 'copy-last-skill' && timing === 'anytime' ? 'after_draw' : timing)
  if (timing !== 'anytime') {
    requireRule(!blocksActive(game, actor), 'SKILLS_BLOCKED', '养精蓄锐期间不能再使用主动技能')
  }
  requireRule(Boolean(options.tile) === Boolean(policy.tile), 'INVALID_CHOICE',
    policy.tile ? '请选择一种麻将牌' : '此技能无需指定麻将牌')
  requireRule(Boolean(options.suit) === Boolean(policy.suit), 'INVALID_CHOICE',
    policy.suit ? '请选择一门花色' : '此技能无需指定花色')
  requireRule(Boolean(options.amount) === Boolean(policy.amount), 'INVALID_CHOICE',
    policy.amount ? '请选择要换的牌数' : '此技能无需指定数量')
  const targets = readTargets(policy.target, actor, options.targets ?? [])
  const taunt = effectsOf(game, 'taunt-player').find((effect) => effect.targets.includes(actor))
  if (taunt && (policy.target === 'opponent' || policy.target === 'any')) {
    requireRule(targets[0] === taunt.source, 'TAUNTED', '你被嘲讽了，这个技能只能以嘲讽你的人为目标')
  }
  return { actor, card, effectiveSkillId, targets, options }
}

export interface ChainState {
  live: boolean
  actor: Seat
  targets: Seat[]
  // 生效（未被取消）的反制链节点
  active: ChainLink[]
}

// 自顶向下先算出哪些牌被取消，再自底向上把生效的修改依次作用到原技能上。
export function resolveChain(pending: PendingSkill): ChainState {
  const cancelled = new Set<number>()
  let baseCancelled = false
  for (let index = pending.chain.length - 1; index >= 0; index--) {
    if (cancelled.has(index) || pending.chain[index]!.kind !== 'cancel') continue
    if (index === 0) baseCancelled = true
    else cancelled.add(index - 1)
  }
  const policy = policyFor(pending.effectiveSkillId)
  let live = !baseCancelled
  let actor = pending.actor
  let targets = [...pending.targets]
  const active: ChainLink[] = []
  pending.chain.forEach((link, index) => {
    if (cancelled.has(index)) return
    active.push(link)
    switch (link.kind) {
      case 'protect':
        if (policy.split && targets.length > 1) targets = targets.filter((seat) => seat !== link.seat)
        else live = false
        break
      case 'redirect':
        targets = [link.target!]
        break
      case 'reflect':
        targets = [actor]
        actor = link.seat
        break
    }
  })
  return { live, actor, targets, active }
}

function topSeat(pending: PendingSkill) {
  return pending.chain.at(-1)?.seat ?? pending.actor
}

export function counterOptions(game: GameState, pending: PendingSkill, seat: Seat): CounterOption[] {
  if (game.omen === 'blood_moon' || blocksSkills(game, seat)) return []
  const state = resolveChain(pending)
  const policy = policyFor(pending.effectiveSkillId)
  const targeted = state.live && state.targets.includes(seat) && state.actor !== seat
  const sole = targeted && state.targets.length === 1
  return game.hands[seat]!.flatMap((card) => {
    const option = { cardInstanceId: card.instanceId, validTargets: [] as Seat[] }
    switch (counterKind(card.skillId)) {
      case 'protect': return targeted ? [option] : []
      case 'reflect': return sole && policy.reflect ? [option] : []
      case 'redirect':
        if (!sole || !policy.redirect) return []
        option.validTargets = seats.filter((other) => other !== seat && other !== state.actor)
        return option.validTargets.length ? [option] : []
      case 'cancel': return topSeat(pending) !== seat ? [option] : []
      default: return []
    }
  })
}

export function validateCounter(
  game: GameState,
  pending: PendingSkill,
  seat: Seat,
  action: Extract<GameAction, { type: 'counter' }>,
): ChainLink {
  const option = counterOptions(game, pending, seat).find((item) => item.cardInstanceId === action.cardInstanceId)
  requireRule(option, 'INELIGIBLE_COUNTER', '这张牌不能反制当前技能')
  const card = game.hands[seat]!.find((item) => item.instanceId === action.cardInstanceId)!
  const kind = counterKind(card.skillId)!
  if (kind === 'redirect') {
    requireRule(action.target !== undefined && option.validTargets.includes(action.target),
      'INVALID_TARGET', '请选择一名符合条件的新目标')
    return { seat, card, kind, target: action.target }
  }
  requireRule(action.target === undefined, 'INVALID_TARGET', '这张反制牌无需指定目标')
  return { seat, card, kind }
}

export function eligibleSeats(game: GameState, pending: PendingSkill) {
  return seats.filter((seat) => counterOptions(game, pending, seat).length > 0)
}
