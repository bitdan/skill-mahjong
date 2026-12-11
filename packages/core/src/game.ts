import { CARD_CATALOG_VERSION, getCard } from '@skill-mahjong/cards'
import { roomSettingsSchema, seats } from '@skill-mahjong/shared'
import type { CardInstance, GameAction, GameView, RoomSettings, Seat } from '@skill-mahjong/shared'
import { discardCard, makeDeckState, takeCards } from './deck.ts'
import {
  clearWildEffect, confirmationSeats, instruction, recordEffect, skillName,
  tickDiscardEffects, tickEndEffects, tickSkipEffects, tickStartEffects,
} from './effects.ts'
import { requireRule } from './errors.ts'
import { hasOverflow, seatName, stepSeat, writeLog } from './model.ts'
import type { DeclaredSkill, GameConfirmation, GameContext, GameState, PendingSkill } from './model.ts'
import { counterOptions, declareSkill, isStillLegal, policyFor, validateCounter } from './policy.ts'

export function startGame(settings: RoomSettings, ctx: GameContext, dealer: Seat = 0): GameState {
  requireRule(roomSettingsSchema.safeParse(settings).success, 'INVALID_SETTINGS', '对局设置无效')
  const id = ctx.id()
  const game: GameState = {
    ...makeDeckState(settings.pool, id, seats.length, settings.initialCards, ctx.random),
    id,
    catalogVersion: CARD_CATALOG_VERSION,
    settings: structuredClone(settings),
    status: 'playing',
    currentSeat: dealer,
    direction: 1,
    phase: 'before_draw',
    drewTile: false,
    turn: 1,
    rounds: 0,
    completedTurns: 0,
    lastRoundTurn: 0,
    claimedTurn: false,
    turnHasEvents: false,
    replaySeat: null,
    kongEvents: [],
    drawCredits: [0, 0, 0, 0],
    activeUsed: 0,
    offTurnUsed: [],
    lastSkillId: null,
    pending: null,
    confirmation: null,
    effects: [],
    logs: [],
    winner: null,
  }
  writeLog(game, ctx, `本局开始，每人领到 ${settings.initialCards} 张技能牌。`)
  return game
}

function endGame(game: GameState, winner: Seat | null, ctx: GameContext) {
  game.status = 'finished'
  game.winner = winner
  game.effects = []
  game.confirmation = null
  writeLog(game, ctx, winner === null ? '本局流局。' : `${seatName(winner)}获胜，本局结束。`)
}

function heldCard(game: GameState, actor: Seat, cardInstanceId: string) {
  const card = game.hands[actor]!.find((item) => item.instanceId === cardInstanceId)
  requireRule(card, 'CARD_NOT_HELD', '这张技能牌不在你的手牌中')
  return card
}

function removeCard(game: GameState, actor: Seat, card: CardInstance) {
  game.hands[actor] = game.hands[actor]!.filter((item) => item.instanceId !== card.instanceId)
}

function consumeCard(game: GameState, actor: Seat, card: CardInstance) {
  removeCard(game, actor, card)
  game.discardPile.push(card)
}

function beginEffect(game: GameState, skill: DeclaredSkill, ctx: GameContext, resume: DeclaredSkill | null = null) {
  if (skill.effectiveSkillId === '38') {
    game.lastSkillId = skill.card.skillId
    writeLog(game, ctx, `${seatName(skill.actor)}的「天胡降临」结算成功。`)
    endGame(game, skill.actor, ctx)
    return
  }
  const win = skill.effectiveSkillId === '40' && skill.options.choice === 'wild_win'
  game.status = 'confirming'
  game.confirmation = {
    id: ctx.id(), actor: skill.actor, skill, resume, kind: win ? 'win' : 'effect',
    instruction: instruction(game, skill), remainingSeats: win ? [skill.actor] : confirmationSeats(skill),
  }
}

function returnToPlay(game: GameState) {
  game.status = 'playing'
  game.confirmation = null
}

function recheck(
  game: GameState, skill: DeclaredSkill, remainingSeats: Seat[], detail: string, ctx: GameContext,
) {
  game.status = 'confirming'
  game.confirmation = {
    id: ctx.id(), actor: skill.actor, kind: 'recheck', skill, resume: null,
    instruction: detail, remainingSeats,
  }
}

function recheckRetargeting(game: GameState, skill: DeclaredSkill, ctx: GameContext) {
  recheck(game, skill, confirmationSeats(skill),
    `请先核对新目标的线下条件。全员确认后再执行：${instruction(game, skill)}`, ctx)
}

function priority(game: GameState, pending: PendingSkill, seat: Seat) {
  const distance = ((seat - pending.actor) * game.direction + seats.length) % seats.length
  return pending.targets.includes(seat) ? distance : seats.length + distance
}

function settleCounter(game: GameState, ctx: GameContext) {
  const pending = game.pending!
  const ordered = [...pending.eligible].sort((a, b) => priority(game, pending, a) - priority(game, pending, b))
  const defender = ordered.find((seat) => pending.responses[seat]?.type === 'counter')
  game.pending = null
  game.discardPile.push(pending.card)
  returnToPlay(game)
  if (defender === undefined) {
    beginEffect(game, pending, ctx)
    return
  }

  const action = pending.responses[defender]!
  if (action.type !== 'counter') throw new Error('Expected a submitted counter')
  const { card, insert, option } = validateCounter(game, pending, defender, action)
  consumeCard(game, defender, card)
  writeLog(game, ctx, `${seatName(defender)}以「${getCard(card.skillId)!.name}」反制「${skillName(pending)}」。`)
  switch (card.skillId) {
    case '25': {
      if (!policyFor(pending).split || pending.targets.length === 1) return
      const targets = pending.targets.filter((seat) => seat !== defender)
      beginEffect(game, { ...pending, targets }, ctx)
      break
    }
    case '26':
      recheckRetargeting(game, { ...pending, actor: defender, targets: [pending.actor] }, ctx)
      break
    case '27':
    case '28':
    case '30':
      recheckRetargeting(game, { ...pending, targets: [action.target ?? option.validTargets[0]!] }, ctx)
      break
    case '29':
      break
    case '31':
      consumeCard(game, defender, insert!.card)
      beginEffect(game, insert!, ctx, pending)
      break
    case '37':
      beginEffect(game, {
        actor: defender, card, effectiveSkillId: '37', targets: seats.filter((seat) => seat !== defender),
        options: { conditionsConfirmed: true },
      }, ctx)
      break
  }
}

function play(game: GameState, actor: Seat, action: Extract<GameAction, { type: 'play' }>, ctx: GameContext) {
  const card = heldCard(game, actor, action.cardInstanceId)
  const skill = declareSkill(game, actor, card, action.options)
  if (actor === game.currentSeat) {
    requireRule(game.activeUsed < game.settings.activeLimit, 'ACTIVE_LIMIT', '本回合主动技能次数已用完')
    game.activeUsed++
  } else {
    requireRule(!game.offTurnUsed.includes(actor), 'ACTIVE_LIMIT', '这个回合已使用过特殊时机技能')
    game.offTurnUsed.push(actor)
  }
  game.turnHasEvents = true
  removeCard(game, actor, card)
  game.pending = {
    ...skill,
    id: ctx.id(),
    deadline: ctx.now + game.settings.counterSeconds * 1000,
    eligible: seats.filter((seat) => counterOptions(game, skill, seat).length > 0),
    responses: {},
  }
  game.status = 'countering'
  writeLog(game, ctx, `${seatName(actor)}声明使用「${skillName(skill)}」。`)
  if (game.pending.eligible.length === 0) settleCounter(game, ctx)
}

function respond(
  game: GameState,
  seat: Seat,
  action: Extract<GameAction, { type: 'counter' | 'pass' }>,
  ctx: GameContext,
) {
  const { pending } = game
  requireRule(pending && pending.id === action.pendingId, 'NO_PENDING_SKILL', '此反制窗口已关闭或已经更换')
  requireRule(ctx.now < pending.deadline, 'COUNTER_EXPIRED', '反制时间已结束')
  requireRule(pending.eligible.includes(seat), 'INELIGIBLE_COUNTER', '你没有可用于本次反制的技能牌')
  requireRule(!pending.responses[seat], 'ALREADY_RESPONDED', '你已提交本次反制响应')
  if (action.type === 'counter') validateCounter(game, pending, seat, action)
  pending.responses[seat] = action
  if (pending.eligible.every((player) => pending.responses[player])) settleCounter(game, ctx)
}

function continueAfterPreempt(game: GameState, confirmation: GameConfirmation, ctx: GameContext) {
  const { resume } = confirmation
  if (!resume) return
  if (!isStillLegal(game, resume)) {
    writeLog(game, ctx, `「${skillName(resume)}」在抢先技能结算后已不符合使用条件，取消。`)
    return
  }
  recheck(game, resume, [resume.actor],
    `抢先技能已经结算。请${seatName(resume.actor)}确认「${skillName(resume)}」的线下条件仍然满足。`, ctx)
}

function confirm(
  game: GameState,
  actor: Seat,
  action: Extract<GameAction, { type: 'confirm' }>,
  ctx: GameContext,
) {
  const { confirmation } = game
  requireRule(confirmation && confirmation.id === action.confirmationId
    && confirmation.remainingSeats.includes(actor), 'NOT_CONFIRMING', '没有需要你确认的结算，或你已确认')
  const { skill } = confirmation
  if (confirmation.kind === 'recheck') {
    requireRule(action.approved !== undefined, 'RECHECK_REQUIRED', '请确认原技能条件是否仍然满足')
    if (action.approved) {
      confirmation.remainingSeats = confirmation.remainingSeats.filter((seat) => seat !== actor)
      if (confirmation.remainingSeats.length > 0) return
    }
    returnToPlay(game)
    if (action.approved) beginEffect(game, skill, ctx)
    else writeLog(game, ctx, `「${skillName(skill)}」的线下条件已改变，取消。`)
    return
  }
  if (confirmation.kind === 'win') {
    requireRule(action.approved !== undefined, 'WIN_CONFIRMATION_REQUIRED', '请确认是否可以胡牌')
    if (action.approved) {
      game.lastSkillId = skill.card.skillId
      endGame(game, skill.actor, ctx)
    } else {
      returnToPlay(game)
      writeLog(game, ctx, '万物皆可胡未能胡牌，本局继续。')
    }
    return
  }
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
    continueAfterPreempt(game, confirmation, ctx)
    return
  }
  if (action.clearWild) clearWildEffect(game, actor)
  confirmation.remainingSeats = confirmation.remainingSeats.filter((seat) => seat !== actor)
  if (confirmation.remainingSeats.length > 0) return

  recordEffect(game, skill, ctx)
  if (skill.effectiveSkillId !== '37') game.lastSkillId = skill.card.skillId
  writeLog(game, ctx, `「${skillName(skill)}」已确认结算。`)
  returnToPlay(game)
  continueAfterPreempt(game, confirmation, ctx)
}

function resolveDispute(game: GameState, confirmationId: string, ctx: GameContext) {
  const confirmation = game.confirmation
  requireRule(confirmation?.kind === 'dispute' && confirmation.id === confirmationId,
    'NO_DISPUTE', '此结算没有待记录的争议')
  returnToPlay(game)
  writeLog(game, ctx, `房主确认已核对「${skillName(confirmation.skill)}」的线下争议，本局继续。`)
  continueAfterPreempt(game, confirmation, ctx)
}

function skipNormalSeat(game: GameState, seat: Seat, ctx: GameContext) {
  if (!tickSkipEffects(game, seat)) return false
  writeLog(game, ctx, `${seatName(seat)}跳过本次正常回合，仍可吃碰杠胡。`)
  return true
}

function advance(game: GameState, action: Extract<GameAction, { type: 'advance' }>, ctx: GameContext) {
  requireRule(!hasOverflow(game, game.currentSeat), 'HAND_OVER_LIMIT', '当前行动者需要先弃去超出上限的技能牌')
  if (game.phase !== 'after_discard') {
    requireRule(action.nextSeat === undefined && !action.claimed && !action.replacementDraw && !action.replayable,
      'WRONG_PHASE', '请在完成出牌及响应后设置下一位')
    if (game.phase === 'before_draw') {
      game.phase = 'after_draw'
      game.drewTile = true
      game.replaySeat = null
      writeLog(game, ctx, `${seatName(game.currentSeat)}已摸牌。`)
    } else {
      game.phase = 'after_discard'
      if (game.effects.length) game.turnHasEvents = true
      tickDiscardEffects(game)
      writeLog(game, ctx, `${seatName(game.currentSeat)}已完成本次出牌。`)
    }
    return
  }

  requireRule(!action.claimed || action.nextSeat !== undefined, 'INVALID_TARGET', '请选择吃碰杠后的实际行动者')
  requireRule(!action.replacementDraw || action.claimed, 'WRONG_PHASE', '只有吃碰杠接手时需要单独确认补摸')
  const previous = game.currentSeat
  tickEndEffects(game)
  game.completedTurns++
  game.replaySeat = action.replayable && !action.claimed && !game.claimedTurn && !game.turnHasEvents
    && game.effects.length === 0 ? previous : null
  const autoNext = stepSeat(previous, game.direction)
  let next = action.nextSeat ?? autoNext
  if (!action.claimed) {
    for (let skipped = autoNext; skipped !== next; skipped = stepSeat(skipped, game.direction)) {
      skipNormalSeat(game, skipped, ctx)
    }
    while (skipNormalSeat(game, next, ctx)) next = stepSeat(next, game.direction)
  }
  tickStartEffects(game, next)
  game.currentSeat = next
  game.claimedTurn = action.claimed ?? false
  game.drewTile = action.replacementDraw ?? false
  game.phase = action.claimed ? 'after_draw' : 'before_draw'
  game.turn++
  game.activeUsed = 0
  game.offTurnUsed = []
  game.turnHasEvents = false
  writeLog(game, ctx, `轮到${seatName(next)}。`)
}

function roundCanBeConfirmed(game: GameState) {
  return game.completedTurns - game.lastRoundTurn >= seats.length
}

function awardKong(game: GameState, action: Extract<GameAction, { type: 'awardKong' }>, ctx: GameContext) {
  requireRule(game.settings.kongBonus > 0, 'BONUS_DISABLED', '本局未启用杠牌奖励')
  const eventId = `${game.turn}:${action.seat}:${action.ordinal ?? 1}`
  requireRule(!game.kongEvents.includes(eventId), 'KONG_ALREADY_AWARDED', '此回合的这次杠牌奖励已发放')
  game.kongEvents.push(eventId)
  game.drawCredits[action.seat]! += game.settings.kongBonus
  game.turnHasEvents = true
  writeLog(game, ctx, `${seatName(action.seat)}获得 ${game.settings.kongBonus} 次杠牌抽卡机会。`)
}

function completeRound(game: GameState, ctx: GameContext) {
  requireRule(roundCanBeConfirmed(game), 'ROUND_INCOMPLETE', '确认一圈前请先完成四个行动回合')
  game.lastRoundTurn += seats.length
  game.rounds++
  game.replaySeat = null
  const rate = game.settings.bonusEveryRounds
  if (rate > 0 && game.rounds % rate === 0) {
    game.drawCredits = game.drawCredits.map((credits) => credits + 1)
    writeLog(game, ctx, `已完成第 ${game.rounds} 圈，每人获得一次抽卡机会。`)
  } else {
    writeLog(game, ctx, `房主确认完成第 ${game.rounds} 圈。`)
  }
}

function draw(game: GameState, seat: Seat, ctx: GameContext) {
  requireRule(!hasOverflow(game, seat), 'HAND_OVER_LIMIT', '请先将技能牌弃至持有上限')
  requireRule(game.drawCredits[seat]! > 0, 'NO_DRAW_CREDIT', '暂时没有可用的抽卡机会')
  const { state, drawn } = takeCards(game, seat, 1, ctx.random)
  requireRule(drawn.length > 0, 'NO_CARDS', '牌堆和弃牌区均无技能牌')
  Object.assign(game, state)
  game.drawCredits[seat]!--
  game.turnHasEvents = true
  writeLog(game, ctx, `${seatName(seat)}抽取了一张技能牌。`)
}

export function applyGameAction(previous: GameState, actor: Seat, action: GameAction, ctx: GameContext): GameState {
  requireRule(seats.includes(actor), 'INVALID_SEAT', '座位无效')
  requireRule(previous.status !== 'finished', 'GAME_FINISHED', '本局已经结束')
  const game = structuredClone(previous)
  if (action.type === 'end' && game.status !== 'countering') {
    endGame(game, action.winner ?? null, ctx)
    return game
  }
  if (action.type === 'expireWild' && (game.status === 'playing' || game.status === 'confirming')) {
    requireRule(clearWildEffect(game, actor, action.effectId), 'NO_WILD_EFFECT', '你没有待结束的万能牌效果')
    game.turnHasEvents = true
    writeLog(game, ctx, `${seatName(actor)}确认万能牌已打出或换走。`)
    return game
  }
  if (game.status === 'countering' && (action.type === 'counter' || action.type === 'pass')) {
    respond(game, actor, action, ctx)
    return game
  }
  if (game.status === 'confirming' && action.type === 'confirm') {
    confirm(game, actor, action, ctx)
    return game
  }
  if (game.status === 'confirming' && action.type === 'resolveDispute') {
    resolveDispute(game, action.confirmationId, ctx)
    return game
  }
  requireRule(game.status === 'playing', 'GAME_BUSY', '请等待当前技能结算完成')
  switch (action.type) {
    case 'draw':
      draw(game, actor, ctx)
      break
    case 'discard':
      Object.assign(game, discardCard(game, actor, action.cardInstanceId))
      game.turnHasEvents = true
      writeLog(game, ctx, `${seatName(actor)}弃掉了一张技能牌。`)
      break
    case 'play':
      play(game, actor, action, ctx)
      break
    case 'advance':
      advance(game, action, ctx)
      break
    case 'awardKong':
      awardKong(game, action, ctx)
      break
    case 'completeRound':
      completeRound(game, ctx)
      break
    default:
      requireRule(false, 'WRONG_PHASE', '当前没有可以进行的这类操作')
  }
  return game
}

export function expireCounter(previous: GameState, ctx: GameContext): GameState {
  if (previous.status !== 'countering' || !previous.pending || ctx.now < previous.pending.deadline) return previous
  const game = structuredClone(previous)
  settleCounter(game, ctx)
  return game
}

export function projectGame(game: GameState, seat: Seat): GameView {
  const { pending, confirmation } = game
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
    mustDiscard: hasOverflow(game, seat),
    canCompleteRound: game.status === 'playing' && roundCanBeConfirmed(game),
    canReplay: game.phase === 'before_draw' && game.replaySeat !== null,
    lastSkillId: game.lastSkillId,
    pending: pending ? {
      id: pending.id, deadline: pending.deadline, actor: pending.actor, skillId: pending.card.skillId,
      effectiveSkillId: pending.effectiveSkillId, targets: pending.targets, options: pending.options,
      myResponded: Boolean(pending.responses[seat]), counters: counterOptions(game, pending, seat),
    } : null,
    confirmation: confirmation ? {
      id: confirmation.id, kind: confirmation.kind, actor: confirmation.actor,
      instruction: confirmation.instruction, remainingSeats: confirmation.remainingSeats,
    } : null,
    effects: game.effects.map(({ id, description, remaining, skillId, source, targets }) =>
      ({ id, description, remaining, skillId, source, targets })),
    logs: game.logs,
    winner: game.winner,
  })
}
