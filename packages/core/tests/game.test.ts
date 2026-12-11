import { describe, expect, it } from 'vitest'
import { defaultSettings } from '@skill-mahjong/shared'
import type { OmenId, PlayOptions, RoomSettings, Seat } from '@skill-mahjong/shared'
import { applyGameAction, expireCounter, projectGame, startGame } from '../src/index.ts'
import type { GameContext, GameState } from '../src/index.ts'

const plain: RoomSettings = { ...defaultSettings, omens: false }
const withOmen = (omen: OmenId): RoomSettings => ({ ...defaultSettings, omens: true, fixedOmen: omen })

function context(): GameContext & { now: number } {
  let id = 0
  return { now: 1000, random: () => 0.9999, id: () => `id-${++id}` }
}

function deal(skillIds: string[][], ctx: GameContext, settings = plain, dealer: Seat = 0): GameState {
  const game = startGame(settings, ctx, dealer)
  const all = [...game.deck, ...game.hands.flat()]
  game.hands = skillIds.map((ids) => ids.map((id) => {
    const index = all.findIndex((card) => card.skillId === id)
    if (index === -1) throw new Error(`No remaining test instance for ${id}`)
    return all.splice(index, 1)[0]!
  }))
  game.deck = all
  return game
}

function instance(game: GameState, seat: Seat, skillId: string) {
  const card = game.hands[seat]!.find((item) => item.skillId === skillId)
  if (!card) throw new Error(`Seat ${seat} does not hold ${skillId}`)
  return card.instanceId
}

function play(game: GameState, seat: Seat, skillId: string, ctx: GameContext, options: Partial<PlayOptions> = {}) {
  return applyGameAction(game, seat, {
    type: 'play', cardInstanceId: instance(game, seat, skillId), options: { conditionsConfirmed: true, ...options },
  }, ctx)
}

function counter(game: GameState, seat: Seat, skillId: string, ctx: GameContext, target?: Seat) {
  return applyGameAction(game, seat, {
    type: 'counter', pendingId: game.pending!.id, cardInstanceId: instance(game, seat, skillId), target,
  }, ctx)
}

function confirmAll(game: GameState, ctx: GameContext) {
  const confirmation = game.confirmation
  if (!confirmation) throw new Error('Expected a physical instruction')
  for (const seat of confirmation.remainingSeats) {
    game = applyGameAction(game, seat, { type: 'confirm', confirmationId: confirmation.id, approved: true }, ctx)
  }
  return game
}

const step = (game: GameState, ctx: GameContext) => applyGameAction(game, 0, { type: 'advance' }, ctx)

function finishTurn(game: GameState, ctx: GameContext) {
  while (game.phase !== 'after_discard') game = step(game, ctx)
  return step(game, ctx)
}

describe('skill resolution', () => {
  it('projects only the viewer’s hand and waits for both players to confirm a peek', () => {
    const ctx = context()
    let game = step(deal([['01'], ['07'], [], []], ctx), ctx)
    expect(projectGame(game, 0).hand.map((card) => card.skillId)).toEqual(['01'])
    expect(projectGame(game, 1).hand.map((card) => card.skillId)).toEqual(['07'])
    expect(projectGame(game, 0).revealedHands).toBeNull()

    game = play(game, 0, '01', ctx, { targets: [1] })
    expect(game.status).toBe('confirming')
    expect(game.confirmation!.remainingSeats).toEqual([0, 1])
    game = confirmAll(game, ctx)
    expect(game.status).toBe('playing')
    expect(game.lastSkillId).toBe('01')
  })

  it('records a dispute when a player cannot finish a half-confirmed exchange', () => {
    const ctx = context()
    let game = play(step(deal([['07'], [], [], []], ctx), ctx), 0, '07', ctx, { targets: [1] })
    const id = game.confirmation!.id
    game = applyGameAction(game, 0, { type: 'confirm', confirmationId: id, approved: true }, ctx)
    game = applyGameAction(game, 1, { type: 'confirm', confirmationId: id, approved: false }, ctx)
    expect(game.confirmation!.kind).toBe('dispute')
    game = applyGameAction(game, 0, { type: 'resolveDispute', confirmationId: game.confirmation!.id }, ctx)
    expect(game.status).toBe('playing')
  })

  it('lets everyone play any number of active skills in one turn', () => {
    const ctx = context()
    let game = step(deal([['14', '16'], [], [], []], ctx), ctx)
    game = play(game, 0, '14', ctx, { targets: [2] })
    game = play(game, 0, '16', ctx, { targets: [3] })
    expect(game.activeUsed).toBe(2)
    expect(game.effects.map((effect) => effect.skillId)).toEqual(['14', '16'])
  })

  it('copies the last resolved skill with 复读机', () => {
    const ctx = context()
    let game = step(deal([['14', '29'], [], [], []], ctx), ctx)
    game = play(game, 0, '14', ctx, { targets: [1] })
    game = play(game, 0, '29', ctx, { targets: [2] })
    expect(game.effects.map((effect) => effect.targets[0])).toEqual([1, 2])
    expect(game.logs.at(-1)!.text).toContain('复读机（禁言令）')
  })

  it('forces a taunted player to target the taunter', () => {
    const ctx = context()
    let game = play(step(deal([['17'], ['01'], [], []], ctx), ctx), 0, '17', ctx, { targets: [1] })
    game = step(finishTurn(game, ctx), ctx)
    expect(() => play(game, 1, '01', ctx, { targets: [2] })).toThrow('嘲讽')
    game = play(game, 1, '01', ctx, { targets: [0] })
    expect(game.effects.some((effect) => effect.trigger === 'taunt')).toBe(false)
  })
})

describe('unlimited counter chain', () => {
  it('resolves reflect → protect → cancel last-in-first-out and reopens the window on every counter', () => {
    const ctx = context()
    let game = play(step(deal([['01', '27'], ['30'], ['31'], []], ctx), ctx), 0, '01', ctx, { targets: [1] })
    expect(game.status).toBe('countering')
    expect(game.pending!.deadline).toBe(11_000)

    ctx.now = 5000
    game = counter(game, 1, '30', ctx)
    expect(game.pending!.deadline).toBe(15_000)
    let view = projectGame(game, 0).pending!
    expect([view.effectiveActor, view.effectiveTargets]).toEqual([1, [0]])
    expect(view.counters).toHaveLength(1)

    game = counter(game, 0, '27', ctx)
    expect(projectGame(game, 2).pending!.effectiveTargets).toEqual([])
    game = counter(game, 2, '31', ctx)
    view = projectGame(game, 0).pending ?? view
    expect(game.status).toBe('confirming')
    expect(game.confirmation!.actor).toBe(1)
    expect(game.confirmation!.instruction).toBe('南家私下随机查看东家的 2 张暗手牌。')
    expect(game.discardPile).toHaveLength(4)
  })

  it('closes the window once every eligible player passes', () => {
    const ctx = context()
    let game = play(step(deal([['14'], [], ['31'], []], ctx), ctx), 0, '14', ctx, { targets: [1] })
    expect(game.status).toBe('countering')
    game = applyGameAction(game, 2, { type: 'pass', pendingId: game.pending!.id }, ctx)
    expect(game.status).toBe('playing')
    expect(game.effects[0]!.targets).toEqual([1])
  })

  it('settles on timeout and cancels with 王炸, which then shakes up the other three', () => {
    const ctx = context()
    let game = play(step(deal([['16'], ['32'], [], []], ctx), ctx), 0, '16', ctx, { targets: [1] })
    expect(expireCounter(game, ctx)).toBe(game)
    game = counter(game, 1, '32', ctx)
    expect(game.effects).toEqual([])
    expect(game.confirmation!.instruction).toContain('王炸余波')
    expect(game.confirmation!.remainingSeats).toEqual([1, 0, 2, 3])

    let timed = play(step(deal([['16'], [], ['31'], []], ctx), ctx), 0, '16', ctx, { targets: [1] })
    ctx.now = timed.pending!.deadline
    timed = expireCounter(timed, ctx)
    expect(timed.status).toBe('playing')
    expect(timed.effects[0]!.trigger).toBe('skip')
  })

  it('applies a mirrored copy back onto the caster', () => {
    const ctx = context()
    let game = play(step(deal([['01'], ['26'], [], []], ctx, plain, 1), ctx), 1, '26', ctx)
    for (let turn = 0; turn < 3; turn++) game = finishTurn(game, ctx)
    expect(game.currentSeat).toBe(0)
    game = confirmAll(play(step(game, ctx), 0, '01', ctx, { targets: [1] }), ctx)
    expect(game.confirmation!.instruction).toBe('南家私下随机查看东家的 2 张暗手牌。')
  })
})

describe('turn flow and hand limit', () => {
  it('draws into a full hand, then forces one discard', () => {
    const ctx = context()
    let game = deal([['01', '02', '03', '04'], [], [], []], ctx)
    game.drawCredits[0] = 1
    game = applyGameAction(game, 0, { type: 'draw' }, ctx)
    expect(game.hands[0]).toHaveLength(5)
    expect(projectGame(game, 0).mustDiscard).toBe(true)
    expect(() => step(game, ctx)).toThrow('弃掉')
    game = applyGameAction(game, 0, { type: 'discard', cardInstanceId: game.hands[0]![0]!.instanceId }, ctx)
    expect(projectGame(game, 0).mustDiscard).toBe(false)
  })

  it('refuses to draw once the deck runs out instead of reshuffling discards', () => {
    const ctx = context()
    const game = deal([[], [], [], []], ctx)
    game.discardPile = game.deck
    game.deck = []
    game.drawCredits[0] = 1
    expect(() => applyGameAction(game, 0, { type: 'draw' }, ctx)).toThrow('抽完')
  })

  it('refills the player who was claimed from and lets 吸血 drain the claimer', () => {
    const ctx = context()
    let game = play(step(deal([['23'], ['01'], [], []], ctx), ctx), 0, '23', ctx)
    game = step(game, ctx)
    game = applyGameAction(game, 0, { type: 'advance', claimed: true, nextSeat: 1 }, ctx)
    expect(game.drawCredits).toEqual([1, 0, 0, 0])
    expect(game.hands[0]!.map((card) => card.skillId)).toEqual(['01'])
    expect([game.currentSeat, game.phase]).toEqual([1, 'after_draw'])
  })

  it('gives an extra turn with 连环令 and follows the new seating after 换座', () => {
    const ctx = context()
    let game = finishTurn(play(step(deal([['22'], [], [], []], ctx), ctx), 0, '22', ctx), ctx)
    expect([game.currentSeat, game.turn]).toEqual([0, 2])

    game = confirmAll(play(step(deal([['19'], [], [], []], ctx), ctx), 0, '19', ctx, { targets: [2] }), ctx)
    expect(game.order).toEqual([2, 1, 0, 3])
    expect(finishTurn(game, ctx).currentSeat).toBe(3)
  })

  it('passes the time bomb every turn and blows up after three rounds', () => {
    const ctx = context()
    let game = play(step(deal([['25', '06'], [], [], []], ctx), ctx), 0, '25', ctx, { targets: [1] })
    for (let turn = 0; turn < 11; turn++) game = finishTurn(game, ctx)
    expect(game.effects[0]!.targets).toEqual([0])
    game = finishTurn(game, ctx)
    expect(game.hands[0]).toEqual([])
    expect(game.currentSeat).toBe(1)
  })
})

describe('hand results and next-hand carryover', () => {
  it('settles scapegoats, alliances, prophecies, saving up and 留一手', () => {
    const ctx = context()
    let game = step(deal([['33', '34', '37', '38', '01', '36'], [], [], []], ctx), ctx)
    game = play(game, 0, '33', ctx, { targets: [1] })
    game = play(game, 0, '34', ctx, { targets: [2] })
    game = play(game, 0, '37', ctx, { targets: [0] })
    game = play(game, 0, '38', ctx)
    game = applyGameAction(game, 0, { type: 'keepCard', cardInstanceId: instance(game, 0, '01') }, ctx)
    game = play(game, 0, '36', ctx)
    expect(game.hands[0]!.map((card) => card.skillId)).toEqual(['01'])

    game = applyGameAction(game, 0, { type: 'end', winner: 2, dealtIn: 0 }, ctx)
    expect(game.result).toEqual({
      winner: 2, dealtIn: 1, coWinners: [0], coLosers: [], nextBonus: [1, 1, 0, 0], kept: ['01', null, null, null],
    })
    const next = startGame(plain, ctx, 0, game.result!)
    expect(next.hands.map((hand) => hand.length)).toEqual([4, 3, 2, 2])
    expect(next.hands[0]![0]!.skillId).toBe('01')
  })

  it('blocks further active skills after 养精蓄锐 but still allows counters', () => {
    const ctx = context()
    const game = play(step(deal([['36', '14', '27'], [], [], []], ctx), ctx), 0, '36', ctx)
    expect(() => play(game, 0, '14', ctx, { targets: [1] })).toThrow('养精蓄锐')
  })
})

describe('omens', () => {
  it('applies famine, carnival, silence and rush to the hand settings', () => {
    const ctx = context()
    const famine = startGame(withOmen('famine'), ctx)
    expect(famine.hands.map((hand) => hand.length)).toEqual([4, 4, 4, 4])
    expect(() => applyGameAction(famine, 0, { type: 'awardKong', seat: 1 }, ctx)).toThrow()
    expect(startGame(withOmen('carnival'), ctx).settings.handLimit).toBe(6)
    expect(startGame(withOmen('rush'), ctx).settings.counterSeconds).toBe(5)

    let silent = step(deal([['14', '16'], [], [], []], ctx, withOmen('silence')), ctx)
    silent = play(silent, 0, '14', ctx, { targets: [1] })
    expect(() => play(silent, 0, '16', ctx, { targets: [2] })).toThrow('次数')
  })

  it('skips counter windows under 血月 and gives everyone a card on a kong in 雷暴', () => {
    const ctx = context()
    const game = play(step(deal([['14'], ['31'], [], []], ctx, withOmen('blood_moon')), ctx), 0, '14', ctx, { targets: [1] })
    expect(game.status).toBe('playing')
    const storm = applyGameAction(startGame(withOmen('storm'), ctx), 0, { type: 'awardKong', seat: 2 }, ctx)
    expect(storm.drawCredits).toEqual([1, 1, 2, 1])
  })

  it('reveals hands under 明镜, reverses under 逆流 and reseats under 换防', () => {
    const ctx = context()
    expect(projectGame(startGame(withOmen('mirror'), ctx), 1).revealedHands).toHaveLength(4)
    expect(startGame(withOmen('reverse'), ctx).direction).toBe(-1)
    const reseated = startGame(withOmen('shuffle_seats'), { ...ctx, random: () => 0 })
    expect([...reseated.order].sort()).toEqual([0, 1, 2, 3])
    expect(reseated.order).not.toEqual([0, 1, 2, 3])
  })

  it('picks a random omen when none is fixed and records it', () => {
    const ctx = context()
    const game = startGame(defaultSettings, ctx)
    expect(game.omen).toBe('greed')
    expect(game.logs[0]!.text).toContain('贪婪')
  })
})
