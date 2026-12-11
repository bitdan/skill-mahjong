import { CARD_CATALOG_VERSION, getCard } from '@skill-mahjong/cards'
import { omenIds, roomSettingsSchema, seats } from '@skill-mahjong/shared'
import type { CardInstance, GameAction, GameResult, GameView, OmenId, RoomSettings, Seat } from '@skill-mahjong/shared'
import { discardCard, makeDeckState, shuffleCards, takeCards } from './deck.ts'
import {
  clearWildEffect, confirmationSeats, instruction, recordEffect, skillName, stealSkillCard,
  tickDiscardEffects, tickEndEffects, tickSkipEffects, tickStartEffects,
} from './effects.ts'
import { requireRule } from './errors.ts'
import { effectsOf, keyOf, mustDiscard, seatName, stepSeat, writeLog } from './model.ts'
import type { Carryover, DeclaredSkill, GameContext, GameState } from './model.ts'
import { counterOptions, declareSkill, eligibleSeats, isInstant, policyFor, resolveChain, validateCounter } from './policy.ts'

function pickOmen(settings: RoomSettings, random: () => number): OmenId | null {
  if (!settings.omens) return null
  return settings.fixedOmen ?? omenIds[Math.floor(random() * omenIds.length)]!
}

// 天象改的是本局实际生效的设置。
function applyOmen(settings: RoomSettings, omen: OmenId | null): RoomSettings {
  const effective = { ...structuredClone(settings), claimBonus: settings.claimBonus ?? 1 }
  switch (omen) {
    case 'harvest': effective.initialCards += 2; break
    case 'famine': Object.assign(effective, { initialCards: 4, kongBonus: 0, claimBonus: 0, bonusEveryRounds: 0 }); break
    case 'carnival': effective.handLimit = 6; break
    case 'silence': effective.activeLimit = 1; break
    case 'rush': effective.counterSeconds = Math.min(effective.counterSeconds, 5); break
  }
  return effective
}

export function startGame(settings: RoomSettings, ctx: GameContext, dealer: Seat = 0, carry?: Carryover): GameState {
  requireRule(roomSettingsSchema.safeParse(settings).success, 'INVALID_SETTINGS', '对局设置无效')
  const id = ctx.id()
  const omen = pickOmen(settings, ctx.random)
  const effective = applyOmen(settings, omen)
  const counts = seats.map((seat) => Math.max(0, effective.initialCards + (carry?.nextBonus[seat] ?? 0)))
  const order = omen === 'shuffle_seats' ? shuffleCards([...seats], ctx.random) : [...seats]
  const game: GameState = {
    ...makeDeckState(effective.pool, id, seats.length, counts, ctx.random, carry?.kept ?? []),
    id,
    catalogVersion: CARD_CATALOG_VERSION,
    settings: effective,
    omen,
    order,
    status: 'playing',
    currentSeat: dealer,
    direction: omen === 'reverse' ? -1 : 1,
    phase: 'before_draw',
    drewTile: false,
    turn: 1,
    rounds: 0,
    completedTurns: 0,
    lastRoundTurn: 0,
    kongEvents: [],
    drawCredits: [0, 0, 0, 0],
    discardDue: [0, 0, 0, 0],
    activeUsed: 0,
    lastSkillId: null,
    pending: null,
    confirmation: null,
    queue: [],
    effects: [],
    extraTurn: null,
    logs: [],
    winner: null,
    result: null,
  }
  const omenName = omen ? `天象「${omenLabel(omen)}」，` : ''
  const extra = counts.some((count) => count !== effective.initialCards)
    ? `起手张数：${seats.map((seat) => `${seatName(seat)} ${game.hands[seat]!.length}`).join('、')}。`
    : `每人领到 ${effective.initialCards} 张技能牌。`
  writeLog(game, ctx, `本局开始，${omenName}${extra}`)
  return game
}

const omenLabels: Record<OmenId, string> = {
  blood_moon: '血月', harvest: '丰年', famine: '饥荒', storm: '雷暴', reverse: '逆流', shuffle_seats: '换防',
  mirror: '明镜', carnival: '狂欢', silence: '寂静', rush: '急速', mercy: '慈悲', greed: '贪婪',
}
const omenLabel = (omen: OmenId) => omenLabels[omen]

function settleResult(game: GameState, winner: Seat | null, reportedDealIn: Seat | null): GameResult {
  let dealtIn = reportedDealIn
  const scapegoat = effectsOf(game, 'transfer-deal-in').find((effect) => effect.source === dealtIn)
  if (dealtIn !== null && scapegoat) dealtIn = scapegoat.targets[0]!
  const coWinners = new Set<Seat>()
  const coLosers = new Set<Seat>()
  for (const alliance of effectsOf(game, 'form-alliance')) {
    const pair = [alliance.source, alliance.targets[0]!]
    for (const [member, partner] of [pair, [...pair].reverse()] as [Seat, Seat][]) {
      if (winner === member && partner !== winner) coWinners.add(partner)
      if (dealtIn === member && partner !== dealtIn) coLosers.add(partner)
    }
  }
  const nextBonus = [0, 0, 0, 0]
  if (dealtIn !== null) nextBonus[dealtIn]! += game.omen === 'mercy' ? 2 : 1
  if (winner !== null && game.omen === 'greed') nextBonus[winner]! += 2
  for (const effect of effectsOf(game, 'save-for-next')) nextBonus[effect.source]! += 2
  for (const effect of effectsOf(game, 'predict-winner')) {
    const predicted = effect.targets[0]!
    const self = predicted === effect.source
    if (winner === predicted) nextBonus[effect.source]! += self ? 3 : 2
    else if (self) nextBonus[effect.source]! -= 1
  }
  const kept: (string | null)[] = [null, null, null, null]
  for (const effect of effectsOf(game, 'keep-one-card')) {
    const hand = game.hands[effect.source]!
    const card = hand.find((item) => item.instanceId === effect.keepCardId) ?? hand[0]
    kept[effect.source] = card?.skillId ?? null
  }
  return { winner, dealtIn, coWinners: [...coWinners], coLosers: [...coLosers], nextBonus, kept }
}

function endGame(game: GameState, winner: Seat | null, dealtIn: Seat | null, ctx: GameContext) {
  const result = settleResult(game, winner, dealtIn)
  game.status = 'finished'
  game.winner = winner
  game.result = result
  game.effects = []
  game.queue = []
  game.pending = null
  game.confirmation = null
  const parts = [winner === null ? '本局流局' : `${seatName(winner)}胡牌`]
  if (result.coWinners.length) parts.push(`盟友${result.coWinners.map(seatName).join('、')}同算赢`)
  if (result.dealtIn !== null) parts.push(`${seatName(result.dealtIn)}点炮${result.dealtIn !== dealtIn ? '（背锅）' : ''}`)
  if (result.coLosers.length) parts.push(`${result.coLosers.map(seatName).join('、')}连带算输`)
  writeLog(game, ctx, `${parts.join('，')}。本局结束。`)
}

function heldCard(game: GameState, actor: Seat, cardInstanceId: string) {
  const card = game.hands[actor]!.find((item) => item.instanceId === cardInstanceId)
  requireRule(card, 'CARD_NOT_HELD', '这张技能牌不在你的手牌中')
  return card
}

function removeCard(game: GameState, actor: Seat, card: CardInstance) {
  game.hands[actor] = game.hands[actor]!.filter((item) => item.instanceId !== card.instanceId)
}

function returnToPlay(game: GameState) {
  game.status = 'playing'
  game.confirmation = null
}

function rememberSkill(game: GameState, skill: DeclaredSkill) {
  if (keyOf(skill.effectiveSkillId) !== 'cancel-and-redraw') game.lastSkillId = skill.effectiveSkillId
}

function beginEffect(game: GameState, skill: DeclaredSkill, ctx: GameContext) {
  if (isInstant(skill.effectiveSkillId)) {
    recordEffect(game, skill, ctx)
    rememberSkill(game, skill)
    writeLog(game, ctx, `「${skillName(skill)}」生效：${instruction(skill)}`)
    return
  }
  game.status = 'confirming'
  game.confirmation = {
    id: ctx.id(), actor: skill.actor, skill, kind: 'effect',
    instruction: instruction(skill), remainingSeats: confirmationSeats(skill),
  }
}

function processQueue(game: GameState, ctx: GameContext) {
  while (game.status === 'playing' && game.queue.length) beginEffect(game, game.queue.shift()!, ctx)
}

function settle(game: GameState, ctx: GameContext) {
  const pending = game.pending!
  game.pending = null
  game.status = 'playing'
  game.discardPile.push(pending.card, ...pending.chain.map((link) => link.card))
  const state = resolveChain(pending)
  if (state.live) {
    const skill: DeclaredSkill = { ...pending, actor: state.actor, targets: state.targets }
    game.queue.push(skill)
    const [target] = state.targets
    const rule = policyFor(skill.effectiveSkillId).target
    const mirrored = state.targets.length === 1 && target !== state.actor && (rule === 'opponent' || rule === 'any')
      && effectsOf(game, 'mirror-skills').some((effect) => effect.source === target)
    if (mirrored) {
      writeLog(game, ctx, `${seatName(target!)}的镜像生效，${seatName(state.actor)}也要承受「${skillName(skill)}」。`)
      game.queue.push({ ...skill, actor: target!, targets: [state.actor] })
    }
  } else {
    writeLog(game, ctx, `「${skillName(pending)}」被反制，没有生效。`)
  }
  for (const link of state.active) {
    if (keyOf(link.card.skillId) !== 'cancel-and-redraw') continue
    game.queue.push({
      card: link.card, effectiveSkillId: link.card.skillId, actor: link.seat,
      targets: seats.filter((seat) => seat !== link.seat), options: { conditionsConfirmed: true },
    })
  }
  processQueue(game, ctx)
}

function closeIfSettled(game: GameState, ctx: GameContext) {
  const pending = game.pending!
  if (eligibleSeats(game, pending).every((seat) => pending.passed.includes(seat))) settle(game, ctx)
}

function play(game: GameState, actor: Seat, action: Extract<GameAction, { type: 'play' }>, ctx: GameContext) {
  const card = heldCard(game, actor, action.cardInstanceId)
  const skill = declareSkill(game, actor, card, action.options)
  const policy = policyFor(skill.effectiveSkillId)
  if (actor === game.currentSeat && policy.timing !== 'anytime') {
    const limit = game.settings.activeLimit
    requireRule(limit === 0 || game.activeUsed < limit, 'ACTIVE_LIMIT', '本回合主动技能次数已用完')
    game.activeUsed++
  }
  removeCard(game, actor, card)
  if (policy.target === 'opponent' || policy.target === 'any') {
    game.effects = game.effects.filter((effect) => effect.trigger !== 'taunt' || !effect.targets.includes(actor))
  }
  game.pending = {
    ...skill, id: ctx.id(), deadline: ctx.now + game.settings.counterSeconds * 1000, chain: [], passed: [],
  }
  game.status = 'countering'
  const targets = skill.targets.length && skill.targets[0] !== actor ? `，目标${skill.targets.map(seatName).join('、')}` : ''
  writeLog(game, ctx, `${seatName(actor)}使用「${skillName(skill)}」${targets}。`)
  closeIfSettled(game, ctx)
}

function respond(
  game: GameState, seat: Seat, action: Extract<GameAction, { type: 'counter' | 'pass' }>, ctx: GameContext,
) {
  const { pending } = game
  requireRule(pending && pending.id === action.pendingId, 'NO_PENDING_SKILL', '此反制窗口已关闭或已经更换')
  requireRule(ctx.now < pending.deadline, 'COUNTER_EXPIRED', '反制时间已结束')
  requireRule(eligibleSeats(game, pending).includes(seat), 'INELIGIBLE_COUNTER', '你没有可用于本次反制的技能牌')
  if (action.type === 'pass') {
    requireRule(!pending.passed.includes(seat), 'ALREADY_RESPONDED', '你已经选择了不反制')
    pending.passed.push(seat)
  } else {
    const link = validateCounter(game, pending, seat, action)
    removeCard(game, seat, link.card)
    pending.chain.push(link)
    // 有人接牌就重新开窗，所有人都要重新表态；出牌的人视为已表态。
    pending.passed = [seat]
    pending.deadline = ctx.now + game.settings.counterSeconds * 1000
    const name = getCard(link.card.skillId)!.name
    const redirect = link.target === undefined ? '' : `，甩给${seatName(link.target)}`
    writeLog(game, ctx, `${seatName(seat)}打出「${name}」${redirect}（反制第 ${pending.chain.length} 层）。`)
  }
  closeIfSettled(game, ctx)
}

function confirm(game: GameState, actor: Seat, action: Extract<GameAction, { type: 'confirm' }>, ctx: GameContext) {
  const { confirmation } = game
  requireRule(confirmation && confirmation.id === action.confirmationId
    && confirmation.remainingSeats.includes(actor), 'NOT_CONFIRMING', '没有需要你确认的结算，或你已确认')
  const { skill } = confirmation
  if (action.approved === false) {
    if (confirmation.remainingSeats.length < confirmationSeats(skill).length) {
      const report = `${seatName(actor)}报告「${skillName(skill)}」无法继续，其他玩家已确认了部分线下操作。`
      game.confirmation = {
        ...confirmation, id: ctx.id(), kind: 'dispute', remainingSeats: [],
        instruction: `${report}请全桌核对实体牌，由房主记录本次争议后继续。`,
      }
      writeLog(game, ctx, report)
      return
    }
    returnToPlay(game)
    writeLog(game, ctx, `「${skillName(skill)}」线下条件不足，取消执行。`)
    processQueue(game, ctx)
    return
  }
  if (action.clearWild) clearWildEffect(game, actor)
  confirmation.remainingSeats = confirmation.remainingSeats.filter((seat) => seat !== actor)
  if (confirmation.remainingSeats.length > 0) return
  recordEffect(game, skill, ctx)
  rememberSkill(game, skill)
  writeLog(game, ctx, `「${skillName(skill)}」已确认结算。`)
  returnToPlay(game)
  processQueue(game, ctx)
}

function resolveDispute(game: GameState, confirmationId: string, ctx: GameContext) {
  const confirmation = game.confirmation
  requireRule(confirmation?.kind === 'dispute' && confirmation.id === confirmationId,
    'NO_DISPUTE', '此结算没有待记录的争议')
  returnToPlay(game)
  writeLog(game, ctx, `房主确认已核对「${skillName(confirmation.skill)}」的线下争议，本局继续。`)
  processQueue(game, ctx)
}

function skipNormalSeat(game: GameState, seat: Seat, ctx: GameContext) {
  if (!tickSkipEffects(game, seat)) return false
  writeLog(game, ctx, `${seatName(seat)}跳过本次正常回合，仍可碰杠胡。`)
  return true
}

function grantCredits(game: GameState, seat: Seat, count: number, ctx: GameContext, reason: string) {
  if (count <= 0) return
  game.drawCredits[seat]! += count
  writeLog(game, ctx, `${seatName(seat)}${reason}，获得 ${count} 次补牌机会。`)
}

function advance(game: GameState, action: Extract<GameAction, { type: 'advance' }>, ctx: GameContext) {
  requireRule(!mustDiscard(game, game.currentSeat), 'HAND_OVER_LIMIT', '当前行动者需要先弃掉一张技能牌')
  if (game.phase !== 'after_discard') {
    requireRule(action.nextSeat === undefined && !action.claimed && !action.replacementDraw,
      'WRONG_PHASE', '请在完成出牌及响应后设置下一位')
    if (game.phase === 'before_draw') {
      game.phase = 'after_draw'
      game.drewTile = true
      writeLog(game, ctx, `${seatName(game.currentSeat)}已摸牌。`)
    } else {
      game.phase = 'after_discard'
      tickDiscardEffects(game)
      writeLog(game, ctx, `${seatName(game.currentSeat)}已完成本次出牌。`)
    }
    return
  }

  requireRule(!action.claimed || action.nextSeat !== undefined, 'INVALID_TARGET', '请选择碰杠后的实际行动者')
  requireRule(!action.replacementDraw || action.claimed, 'WRONG_PHASE', '只有碰杠接手时需要单独确认补摸')
  const previous = game.currentSeat
  if (action.claimed && action.nextSeat !== previous) {
    const claimer = action.nextSeat!
    grantCredits(game, previous, game.settings.claimBonus, ctx, '的牌被碰杠')
    for (const effect of effectsOf(game, 'drain-on-claim')) {
      if (effect.source === previous) stealSkillCard(game, claimer, previous, ctx, '吸血')
    }
  }
  tickEndEffects(game, ctx)
  game.completedTurns++
  let next: Seat
  if (action.claimed) {
    next = action.nextSeat!
  } else if (game.extraTurn !== null) {
    next = game.extraTurn
    writeLog(game, ctx, `连环令：其他人跳过，${seatName(next)}再走一回合。`)
  } else {
    const autoNext = stepSeat(game, previous, game.direction)
    next = action.nextSeat ?? autoNext
    for (let skipped = autoNext; skipped !== next; skipped = stepSeat(game, skipped, game.direction)) {
      skipNormalSeat(game, skipped, ctx)
    }
    while (skipNormalSeat(game, next, ctx)) next = stepSeat(game, next, game.direction)
  }
  game.extraTurn = null
  tickStartEffects(game, next)
  game.currentSeat = next
  game.drewTile = action.replacementDraw ?? false
  game.phase = action.claimed ? 'after_draw' : 'before_draw'
  game.turn++
  game.activeUsed = 0
  writeLog(game, ctx, `轮到${seatName(next)}。`)
}

function roundCanBeConfirmed(game: GameState) {
  return game.completedTurns - game.lastRoundTurn >= seats.length
}

function awardKong(game: GameState, action: Extract<GameAction, { type: 'awardKong' }>, ctx: GameContext) {
  const storm = game.omen === 'storm'
  requireRule(game.settings.kongBonus > 0 || storm, 'BONUS_DISABLED', '本局未启用杠牌奖励')
  const eventId = `${game.turn}:${action.seat}:${action.ordinal ?? 1}`
  requireRule(!game.kongEvents.includes(eventId), 'KONG_ALREADY_AWARDED', '此回合的这次杠牌奖励已发放')
  game.kongEvents.push(eventId)
  grantCredits(game, action.seat, game.settings.kongBonus, ctx, '杠牌')
  if (storm) {
    for (const seat of seats) grantCredits(game, seat, 1, ctx, '因雷暴')
  }
}

function completeRound(game: GameState, ctx: GameContext) {
  requireRule(roundCanBeConfirmed(game), 'ROUND_INCOMPLETE', '确认一圈前请先完成四个行动回合')
  game.lastRoundTurn += seats.length
  game.rounds++
  const rate = game.settings.bonusEveryRounds
  if (rate > 0 && game.rounds % rate === 0) {
    game.drawCredits = game.drawCredits.map((credits) => credits + 1)
    writeLog(game, ctx, `已完成第 ${game.rounds} 圈，每人获得一次补牌机会。`)
  } else {
    writeLog(game, ctx, `房主确认完成第 ${game.rounds} 圈。`)
  }
}

// 满手时照常补牌：先摸 1 张，再自己挑 1 张弃掉。
function draw(game: GameState, seat: Seat, ctx: GameContext) {
  requireRule(!mustDiscard(game, seat), 'HAND_OVER_LIMIT', '请先弃掉一张技能牌')
  requireRule(game.drawCredits[seat]! > 0, 'NO_DRAW_CREDIT', '暂时没有可用的补牌机会')
  const full = game.hands[seat]!.length >= game.settings.handLimit
  const { state, drawn } = takeCards(game, seat, 1)
  requireRule(drawn.length > 0, 'NO_CARDS', '本局的技能牌堆已经抽完')
  Object.assign(game, state)
  game.drawCredits[seat]!--
  if (full) game.discardDue[seat]!++
  writeLog(game, ctx, `${seatName(seat)}补了一张技能牌${full ? '，手牌已满，需要弃掉一张' : ''}。`)
}

function discard(game: GameState, seat: Seat, cardInstanceId: string, ctx: GameContext) {
  Object.assign(game, discardCard(game, seat, cardInstanceId))
  if (game.discardDue[seat]! > 0) game.discardDue[seat]!--
  writeLog(game, ctx, `${seatName(seat)}弃掉了一张技能牌。`)
}

function keepCard(game: GameState, seat: Seat, cardInstanceId: string, ctx: GameContext) {
  const effect = effectsOf(game, 'keep-one-card').find((item) => item.source === seat)
  requireRule(effect, 'NO_KEEP_EFFECT', '你没有生效中的「留一手」')
  const card = heldCard(game, seat, cardInstanceId)
  effect.keepCardId = card.instanceId
  writeLog(game, ctx, `${seatName(seat)}选好了要留到下一局的技能牌。`)
}

function triggerCurse(game: GameState, effectId: string, victim: Seat, ctx: GameContext) {
  const curse = effectsOf(game, 'curse-tile').find((effect) => effect.id === effectId)
  requireRule(curse, 'NO_CURSE', '这个诅咒已经结束')
  requireRule(victim !== curse.source, 'INVALID_TARGET', '诅咒对施放者自己无效')
  stealSkillCard(game, victim, curse.source, ctx, `${seatName(victim)}打出了被诅咒的「${curse.tile}」`)
}

export function applyGameAction(previous: GameState, actor: Seat, action: GameAction, ctx: GameContext): GameState {
  requireRule(seats.includes(actor), 'INVALID_SEAT', '座位无效')
  requireRule(previous.status !== 'finished', 'GAME_FINISHED', '本局已经结束')
  const game = structuredClone(previous)
  const idle = game.status === 'playing' || game.status === 'confirming'
  switch (action.type) {
    case 'end':
      requireRule(game.status !== 'countering', 'GAME_BUSY', '请等待反制窗口结束')
      endGame(game, action.winner ?? null, action.dealtIn ?? null, ctx)
      return game
    case 'expireWild':
      requireRule(idle, 'GAME_BUSY', '请等待当前技能结算完成')
      requireRule(clearWildEffect(game, actor, action.effectId), 'NO_WILD_EFFECT', '你没有待结束的万能牌效果')
      writeLog(game, ctx, `${seatName(actor)}确认万能牌已打出或换走。`)
      return game
    case 'keepCard':
      requireRule(idle, 'GAME_BUSY', '请等待当前技能结算完成')
      keepCard(game, actor, action.cardInstanceId, ctx)
      return game
    case 'triggerCurse':
      requireRule(idle, 'GAME_BUSY', '请等待当前技能结算完成')
      triggerCurse(game, action.effectId, action.seat, ctx)
      return game
    case 'counter':
    case 'pass':
      requireRule(game.status === 'countering', 'NO_PENDING_SKILL', '当前没有等待反制的技能')
      respond(game, actor, action, ctx)
      return game
    case 'confirm':
      requireRule(game.status === 'confirming', 'NOT_CONFIRMING', '当前没有需要确认的结算')
      confirm(game, actor, action, ctx)
      return game
    case 'resolveDispute':
      requireRule(game.status === 'confirming', 'NO_DISPUTE', '此结算没有待记录的争议')
      resolveDispute(game, action.confirmationId, ctx)
      return game
  }
  requireRule(game.status === 'playing', 'GAME_BUSY', '请等待当前技能结算完成')
  switch (action.type) {
    case 'draw': draw(game, actor, ctx); break
    case 'discard': discard(game, actor, action.cardInstanceId, ctx); break
    case 'play': play(game, actor, action, ctx); break
    case 'advance': advance(game, action, ctx); break
    case 'awardKong': awardKong(game, action, ctx); break
    case 'completeRound': completeRound(game, ctx); break
    default: requireRule(false, 'WRONG_PHASE', '当前没有可以进行的这类操作')
  }
  return game
}

export function expireCounter(previous: GameState, ctx: GameContext): GameState {
  if (previous.status !== 'countering' || !previous.pending || ctx.now < previous.pending.deadline) return previous
  const game = structuredClone(previous)
  settle(game, ctx)
  return game
}

export function projectGame(game: GameState, seat: Seat): GameView {
  const { pending, confirmation } = game
  const chainState = pending ? resolveChain(pending) : null
  return structuredClone({
    id: game.id,
    status: game.status,
    currentSeat: game.currentSeat,
    direction: game.direction,
    phase: game.phase,
    drewTile: game.drewTile,
    turn: game.turn,
    rounds: game.rounds,
    deckCount: game.deck.length,
    discardCount: game.discardPile.length,
    hand: game.hands[seat]!,
    drawCredits: game.drawCredits[seat]!,
    activeUsed: game.currentSeat === seat ? game.activeUsed : 0,
    mustDiscard: mustDiscard(game, seat),
    canCompleteRound: game.status === 'playing' && roundCanBeConfirmed(game),
    lastSkillId: game.lastSkillId,
    pending: pending && chainState ? {
      id: pending.id, deadline: pending.deadline, actor: pending.actor, skillId: pending.card.skillId,
      effectiveSkillId: pending.effectiveSkillId, targets: pending.targets, options: pending.options,
      chain: pending.chain.map(({ seat: by, card, target }) => ({ seat: by, skillId: card.skillId, target })),
      effectiveActor: chainState.actor, effectiveTargets: chainState.live ? chainState.targets : [],
      myResponded: pending.passed.includes(seat), counters: counterOptions(game, pending, seat),
    } : null,
    confirmation: confirmation ? {
      id: confirmation.id, kind: confirmation.kind, actor: confirmation.actor,
      instruction: confirmation.instruction, remainingSeats: confirmation.remainingSeats,
    } : null,
    effects: game.effects.map(({ id, description, remaining, skillId, source, targets, tile, suit, keepCardId }) =>
      ({ id, description, remaining, skillId, source, targets, tile, suit, keepCardId: source === seat ? keepCardId : undefined })),
    logs: game.logs,
    winner: game.winner,
    order: game.order,
    omen: game.omen,
    handLimit: game.settings.handLimit,
    activeLimit: game.settings.activeLimit,
    result: game.result,
    revealedHands: game.omen === 'mirror' || game.status === 'finished' ? game.hands : null,
  })
}
