import { describe, expect, it } from 'vitest'
import { defaultSettings } from '@skill-mahjong/shared'
import type { PlayOptions, Seat } from '@skill-mahjong/shared'
import { applyGameAction, expireCounter, projectGame, startGame } from '../src/index.ts'
import type { GameContext, GameState } from '../src/index.ts'

function context() {
  let id = 0
  return { now: 1000, random: () => 0.9999, id: () => `id-${++id}` }
}

function deal(skillIds: string[][], ctx: GameContext): GameState {
  const game = startGame(defaultSettings, ctx)
  const all = [...game.deck, ...game.hands.flat()]
  game.hands = skillIds.map((ids) => ids.map((id) => {
    const index = all.findIndex((card) => card.skillId === id)
    if (index === -1) throw new Error(`No remaining test instance for ${id}`)
    return all.splice(index, 1)[0]!
  }))
  game.deck = all
  return game
}

function play(game: GameState, seat: Seat, ctx: GameContext, overrides: Partial<PlayOptions> = {}) {
  return applyGameAction(game, seat, {
    type: 'play',
    cardInstanceId: game.hands[seat]![0]!.instanceId,
    options: { conditionsConfirmed: true, ...overrides },
  }, ctx)
}

function counter(game: GameState, seat: Seat, ctx: GameContext, target?: Seat) {
  return applyGameAction(game, seat, {
    type: 'counter',
    cardInstanceId: game.hands[seat]![0]!.instanceId,
    pendingId: game.pending!.id,
    target,
    conditionsConfirmed: true,
  }, ctx)
}

function confirmAll(game: GameState, ctx: GameContext) {
  const confirmation = projectGame(game, 0).confirmation
  if (!confirmation) throw new Error('Expected a physical instruction')
  for (const seat of confirmation.remainingSeats) {
    game = applyGameAction(game, seat, { type: 'confirm', confirmationId: confirmation.id, approved: true }, ctx)
  }
  return game
}

function afterDraw(game: GameState, ctx: GameContext) {
  return applyGameAction(game, 0, { type: 'advance' }, ctx)
}

describe('game rules and private projection', () => {
  it('projects only the viewer’s hand and waits for physical confirmation of a successful exchange', () => {
    const ctx = context()
    const initial = afterDraw(deal([['09'], ['01'], [], []], ctx), ctx)
    const view = projectGame(initial, 0)
    expect(view.hand.map((card) => card.skillId)).toEqual(['09'])
    expect(JSON.stringify(view)).not.toContain(initial.hands[1]![0]!.instanceId)
    const game = play(initial, 0, ctx, { targets: [1] })
    expect(game.status).toBe('confirming')
    expect(game.confirmation?.instruction).toContain('南')
    expect(game.discardPile.map((item) => item.skillId)).toContain('09')
    expect(initial.hands[0]).toHaveLength(1)
    const confirmed = confirmAll(game, ctx)
    expect(confirmed.status).toBe('playing')
    expect(projectGame(confirmed, 0).lastSkillId).toBe('09')
  })

  it('locks the card, prioritizes the target’s amulet over an earlier third-party cancel, and keeps the losing card', () => {
    const ctx = context()
    let game = play(afterDraw(deal([['09'], ['25'], ['29'], []], ctx), ctx), 0, ctx, { targets: [1] })
    expect(game.status).toBe('countering')
    expect(game.deck.map((card) => card.skillId).concat(game.discardPile.map((card) => card.skillId))
      .filter((skillId) => skillId === '09')).toHaveLength(2)
    expect(projectGame(game, 3).pending?.counters).toEqual([])
    game = counter(game, 2, ctx)
    expect(game.status).toBe('countering')
    game = counter(game, 1, ctx)
    expect(game.status).toBe('playing')
    expect(game.hands[2]?.map((card) => card.skillId)).toEqual(['29'])
    expect(game.discardPile.map((card) => card.skillId)).toEqual(['09', '25'])
    expect(game.confirmation).toBeNull()
  })

  it('reflects and redirects 09 with new instructions for the actual participants', () => {
    const ctx = context()
    const reflection = play(afterDraw(deal([['09'], ['26'], [], []], ctx), ctx), 0, ctx, { targets: [1] })
    const reflected = counter(reflection, 1, ctx)
    expect(reflected.confirmation?.kind).toBe('recheck')
    expect(confirmAll(reflected, ctx).confirmation?.instruction).toMatch(/南.*东/)
    const transfer = play(afterDraw(deal([['09'], ['27'], [], []], ctx), ctx), 0, ctx, { targets: [1] })
    expect(() => counter(transfer, 1, ctx, 0)).toThrow()
    const redirected = counter(transfer, 1, ctx, 3)
    expect(redirected.confirmation?.remainingSeats).toEqual([0, 3])
    expect(confirmAll(redirected, ctx).confirmation?.instruction).toMatch(/东.*北/)
  })

  it('applies amulet only to the protected player for 34 and cancels the whole exchange for 33', () => {
    const ctx = context()
    const split = play(afterDraw(deal([['34'], ['25'], [], []], ctx), ctx), 0, ctx)
    const partiallyProtected = counter(split, 1, ctx)
    expect(partiallyProtected.confirmation?.remainingSeats).toEqual([0, 2, 3])
    const exchange = play(deal([['33'], ['25'], [], []], ctx), 0, ctx)
    const stopped = counter(exchange, 1, ctx)
    expect(stopped.status).toBe('playing')
    expect(stopped.confirmation).toBeNull()
  })

  it('allows 29 and 37 to stop 38, rejects a late counter, and finishes once on timeout', () => {
    const ctx = context()
    for (const counterId of ['29', '37']) {
      const pending = play(afterDraw(deal([['38'], [counterId], [], []], ctx), ctx), 0, ctx)
      const stopped = counter(pending, 1, ctx)
      expect(stopped.winner).toBeNull()
      expect(stopped.status).toBe(counterId === '37' ? 'confirming' : 'playing')
    }
    const pending = play(afterDraw(deal([['38'], ['29'], [], []], ctx), ctx), 0, ctx)
    ctx.now = pending.pending!.deadline
    expect(() => counter(pending, 1, ctx)).toThrow('反制时间已结束')
    const finished = expireCounter(pending, ctx)
    expect(finished.status).toBe('finished')
    expect(finished.winner).toBe(0)
    expect(expireCounter(finished, ctx)).toBe(finished)
    expect(() => applyGameAction(finished, 0, { type: 'draw' }, ctx)).toThrow()
  })

  it('blocks another draw or active skill after the allowed overflow until a card is discarded', () => {
    const ctx = context()
    const base = afterDraw(deal([['01', '01', '01', '01'], [], [], []], ctx), ctx)
    const rewarded = applyGameAction(base, 0, { type: 'awardKong', seat: 0 }, ctx)
    expect(() => applyGameAction(rewarded, 0, { type: 'awardKong', seat: 0 }, ctx)).toThrow()
    const drawn = applyGameAction(rewarded, 0, { type: 'draw' }, ctx)
    expect(projectGame(drawn, 0).mustDiscard).toBe(true)
    expect(() => play(drawn, 0, ctx, { targets: [1] })).toThrow()
    const discarded = applyGameAction(drawn, 0, {
      type: 'discard', cardInstanceId: drawn.hands[0]![0]!.instanceId,
    }, ctx)
    expect(projectGame(discarded, 0).mustDiscard).toBe(false)
  })

  it('uses the direction and physical right independently when choosing and applying counters', () => {
    const ctx = context()
    const game = afterDraw(deal([['09'], ['29'], ['30'], []], ctx), ctx)
    game.direction = -1
    let pending = play(game, 0, ctx, { targets: [2] })
    expect(projectGame(pending, 2).pending?.counters[0]?.validTargets).toEqual([3])
    pending = counter(pending, 1, ctx)
    const resolved = counter(pending, 2, ctx)
    expect(resolved.confirmation?.remainingSeats).toEqual([0, 3])
    expect(resolved.hands[1]?.[0]?.skillId).toBe('29')
  })

  it('chooses the next targeted seat in the reversed direction even if another seat responded first', () => {
    const ctx = context()
    const game = afterDraw(deal([['34'], ['25'], [], ['25']], ctx), ctx)
    game.direction = -1
    const pending = counter(play(game, 0, ctx), 1, ctx)
    const resolved = counter(pending, 3, ctx)
    expect(resolved.confirmation?.remainingSeats).toEqual([0, 1, 2])
    expect(resolved.hands[1]?.[0]?.skillId).toBe('25')
  })

  it('applies a preempting effect before rechecking or canceling the original action', () => {
    const ctx = context()
    let game = play(afterDraw(deal([['09'], ['31', '17'], [], []], ctx), ctx), 0, ctx, { targets: [1] })
    game = applyGameAction(game, 1, {
      type: 'counter',
      pendingId: game.pending!.id,
      cardInstanceId: game.hands[1]![0]!.instanceId,
      insert: { cardInstanceId: game.hands[1]![1]!.instanceId, options: { targets: [0], conditionsConfirmed: true } },
    }, ctx)
    expect(game.confirmation?.instruction).toContain('无法使用技能')
    expect(game.discardPile.map((card) => card.skillId)).toEqual(['09', '31', '17'])
    const settled = confirmAll(game, ctx)
    expect(settled.status).toBe('playing')
    expect(settled.effects[0]?.targets).toEqual([0])
    expect(settled.logs.at(-1)?.text).toContain('取消')
  })

  it('allows a claimed turn during a skip, then skips the next normal turn', () => {
    const ctx = context()
    let game = afterDraw(deal([['18'], ['05'], [], []], ctx), ctx)
    game = confirmAll(play(game, 0, ctx, { targets: [1] }), ctx)
    game = applyGameAction(game, 0, { type: 'advance' }, ctx)
    game = applyGameAction(game, 0, { type: 'advance', nextSeat: 1, claimed: true }, ctx)
    expect(game.phase).toBe('after_draw')
    expect(game.currentSeat).toBe(1)
    expect(game.effects.map((effect) => effect.skillId)).toEqual(['18'])
    game = applyGameAction(game, 0, { type: 'advance' }, ctx)
    game = applyGameAction(game, 0, { type: 'advance', nextSeat: 1 }, ctx)
    expect(game.currentSeat).toBe(2)
    expect(game.effects).toEqual([])
  })

  it('uses up a skipped turn when the host selects the actual subsequent seat', () => {
    const ctx = context()
    let game = afterDraw(deal([['18'], [], [], []], ctx), ctx)
    game = confirmAll(play(game, 0, ctx, { targets: [1] }), ctx)
    game = applyGameAction(game, 0, { type: 'advance' }, ctx)
    game = applyGameAction(game, 0, { type: 'advance', nextSeat: 2 }, ctx)
    expect(game.currentSeat).toBe(2)
    expect(game.effects).toEqual([])
  })

  it('allows late round confirmations without losing completed turns or duplicate rewards', () => {
    const ctx = context()
    let game = startGame({ ...defaultSettings, bonusEveryRounds: 2 }, ctx)
    for (let turn = 0; turn < 8; turn++) {
      for (let phase = 0; phase < 3; phase++) game = applyGameAction(game, 0, { type: 'advance' }, ctx)
    }
    game = applyGameAction(game, 0, { type: 'completeRound' }, ctx)
    expect(game.rounds).toBe(1)
    expect(projectGame(game, 0).canCompleteRound).toBe(true)
    game = applyGameAction(game, 0, { type: 'completeRound' }, ctx)
    expect(game.rounds).toBe(2)
    expect(game.drawCredits).toEqual([1, 1, 1, 1])
    expect(projectGame(game, 0).canCompleteRound).toBe(false)
  })

  it('preserves consumption and lets the table continue if a player disputes partial physical execution', () => {
    const ctx = context()
    let game = play(afterDraw(deal([['09'], [], [], []], ctx), ctx), 0, ctx, { targets: [1] })
    const confirmationId = game.confirmation!.id
    game = applyGameAction(game, 0, { type: 'confirm', confirmationId }, ctx)
    const disputed = applyGameAction(game, 1, { type: 'confirm', confirmationId, approved: false }, ctx)
    expect(disputed.confirmation?.kind).toBe('dispute')
    expect(disputed.discardPile.map((card) => card.skillId)).toEqual(['09'])
    expect(disputed.lastSkillId).toBeNull()
    expect(() => applyGameAction(disputed, 0, { type: 'resolveDispute', confirmationId }, ctx)).toThrow()
    const settled = applyGameAction(disputed, 0, {
      type: 'resolveDispute', confirmationId: disputed.confirmation!.id,
    }, ctx)
    expect(settled.status).toBe('playing')
    expect(settled.logs.at(-1)?.text).toContain('线下争议')
  })

  it('expires a ban at the target’s next completed turn and enforces the normal active limit', () => {
    const ctx = context()
    let game = afterDraw(deal([['17', '01'], ['05', '25'], [], []], ctx), ctx)
    game = play(game, 0, ctx, { targets: [1] })
    game = applyGameAction(game, 1, { type: 'pass', pendingId: game.pending!.id }, ctx)
    game = confirmAll(game, ctx)
    expect(() => play(game, 0, ctx, { targets: [2] })).toThrow('本回合主动技能次数')
    game = applyGameAction(game, 0, { type: 'advance' }, ctx)
    game = applyGameAction(game, 0, { type: 'advance', nextSeat: 2 }, ctx)
    expect(() => play(game, 1, ctx)).toThrow('不能使用技能')
    for (const action of [{ type: 'advance' }, { type: 'advance' }, { type: 'advance', nextSeat: 1 }] as const) {
      game = applyGameAction(game, 0, action, ctx)
    }
    expect(game.effects).toHaveLength(1)
    for (const action of [{ type: 'advance' }, { type: 'advance' }, { type: 'advance' }] as const) {
      game = applyGameAction(game, 0, action, ctx)
    }
    expect(game.effects).toEqual([])
  })

  it('updates the phase after draw skills and counts exactly two discards for a river lock', () => {
    const ctx = context()
    let game = confirmAll(play(deal([['04'], ['23'], [], []], ctx), 0, ctx), ctx)
    expect(game.phase).toBe('after_draw')
    for (const action of [{ type: 'advance' }, { type: 'advance' }, { type: 'advance' }] as const) {
      game = applyGameAction(game, 0, action, ctx)
    }
    game = confirmAll(play(game, 1, ctx), ctx)
    expect(game.effects[0]?.remaining).toBe(2)
    game = applyGameAction(game, 0, { type: 'advance' }, ctx)
    expect(game.effects[0]?.remaining).toBe(1)
    for (const action of [{ type: 'advance' }, { type: 'advance' }, { type: 'advance' }] as const) {
      game = applyGameAction(game, 0, action, ctx)
    }
    expect(game.effects).toEqual([])
  })

  it('rewinds only a host-attested ordinary turn and does not refund the time card', () => {
    const ctx = context()
    let game = deal([[], ['36'], [], []], ctx)
    game = applyGameAction(game, 0, { type: 'advance' }, ctx)
    game = applyGameAction(game, 0, { type: 'advance' }, ctx)
    game = applyGameAction(game, 0, { type: 'advance', replayable: true }, ctx)
    expect(projectGame(game, 1).canReplay).toBe(true)
    const replayed = confirmAll(play(game, 1, ctx), ctx)
    expect(replayed.currentSeat).toBe(0)
    expect(replayed.phase).toBe('before_draw')
    expect(replayed.completedTurns).toBe(0)
    expect(replayed.discardPile.map((card) => card.skillId)).toEqual(['36'])
    expect(projectGame(replayed, 1).canReplay).toBe(false)
  })

  it('allows God’s Hand to win only after human confirmation and requires a target for banishment', () => {
    const ctx = context()
    const initial = afterDraw(deal([['40'], [], [], []], ctx), ctx)
    expect(() => play(initial, 0, ctx, { choice: 'banish' })).toThrow('请选择一名')
    const pending = play(initial, 0, ctx, { choice: 'wild_win' })
    expect(pending.status).toBe('confirming')
    const base = { type: 'confirm', confirmationId: pending.confirmation!.id } as const
    expect(applyGameAction(pending, 0, { ...base, approved: false }, ctx).winner).toBeNull()
    expect(applyGameAction(pending, 0, { ...base, approved: true }, ctx).winner).toBe(0)
  })

  it('requires a physical draw after a claim before allowing either draw-only mythic skill', () => {
    const ctx = context()
    for (const skillId of ['38', '40']) {
      let initial = afterDraw(deal([[], [skillId], [], []], ctx), ctx)
      initial = applyGameAction(initial, 0, { type: 'advance' }, ctx)
      const claim = { type: 'advance', nextSeat: 1, claimed: true } as const
      const withoutDraw = applyGameAction(initial, 0, claim, ctx)
      expect(projectGame(withoutDraw, 1).drewTile).toBe(false)
      const choices: Partial<PlayOptions> = skillId === '40' ? { choice: 'wild_win' } : {}
      expect(() => play(withoutDraw, 1, ctx, choices)).toThrow('实际摸牌后')
      const withDraw = applyGameAction(initial, 0, { ...claim, replacementDraw: true }, ctx)
      expect(projectGame(withDraw, 1).drewTile).toBe(true)
      expect(play(withDraw, 1, ctx, choices).status).toBe(skillId === '38' ? 'finished' : 'confirming')
    }
  })

  it('copies a successful skill with new choices but cannot copy a copied result', () => {
    const ctx = context()
    const initial = afterDraw(deal([['32'], [], [], []], ctx), ctx)
    initial.lastSkillId = '07'
    expect(() => play(initial, 0, ctx)).toThrow('请选择一种麻将牌')
    const skill = play(initial, 0, ctx, { tile: '9筒' })
    expect(skill.confirmation?.instruction).toContain('9筒')
    const confirmed = confirmAll(skill, ctx)
    expect(confirmed.lastSkillId).toBe('32')
  })
})
