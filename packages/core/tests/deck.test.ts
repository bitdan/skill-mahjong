import { describe, expect, it } from 'vitest'
import { assertPoolCanDeal, discardCard, makeDeckState, takeCards } from '../src/deck.ts'

const keepOrder = () => 0.9999

describe('skill deck', () => {
  it('deals two different physical cards to each seat, leaving 83 of the 91', () => {
    const game = makeDeckState({ mode: 'classic' }, 'round-1', 4, 2, keepOrder)
    expect(game.deck).toHaveLength(83)
    expect(game.hands.map((hand) => hand.length)).toEqual([2, 2, 2, 2])
    const cards = [...game.deck, ...game.hands.flat()]
    expect(new Set(cards.map((card) => card.instanceId)).size).toBe(91)
    expect(new Set(cards.map((card) => card.skillId)).size).toBe(38)
    expect(game.discardPile).toEqual([])
  })

  it('deals per-seat counts and returns kept cards first', () => {
    const game = makeDeckState({ mode: 'classic' }, 'round', 4, [2, 4, 1, 0], keepOrder, [null, '31', null, null])
    expect(game.hands.map((hand) => hand.length)).toEqual([2, 5, 1, 0])
    expect(game.hands[1]![0]!.skillId).toBe('31')
    expect(game.deck).toHaveLength(91 - 8)
  })

  it('shuffles without changing the number of cards or mixing game IDs', () => {
    const pool = { mode: 'chaos' } as const
    const first = makeDeckState(pool, 'round-1', 4, 0, keepOrder)
    const second = makeDeckState(pool, 'round-2', 4, 0, () => 0)
    expect(second.deck.map((card) => card.skillId)).not.toEqual(first.deck.map((card) => card.skillId))
    expect(new Set(second.deck.map((card) => card.skillId)).size).toBe(38)
    expect(second.deck.some((card) => first.deck.some((previous) => previous.instanceId === card.instanceId)))
      .toBe(false)
  })

  it('uses one deck per hand: discards never come back', () => {
    const initial = makeDeckState({ mode: 'custom', copies: { '01': 2 } }, 'round', 2, 1, keepOrder)
    const [discarded] = initial.hands.flat()
    const withDiscard = discardCard(initial, 0, discarded!.instanceId)
    const empty = takeCards(withDiscard, 1, 1)
    expect(empty.drawn).toEqual([])
    expect(empty.state).toBe(withDiscard)
    expect(withDiscard.discardPile).toEqual([discarded])
  })

  it('rejects undersized and invalid pools and leaves the original hand alone on an illegal discard', () => {
    expect(() => assertPoolCanDeal({ mode: 'custom', copies: { '01': 7 } }, 4, 2))
      .toThrow('卡池至少需要 8 张')
    expect(() => assertPoolCanDeal({ mode: 'custom', copies: { '39': 10 } }, 4, 2)).toThrow()
    const game = makeDeckState({ mode: 'chaos' }, 'round', 4, 2, keepOrder)
    const before = structuredClone(game)
    expect(() => discardCard(game, 0, game.hands[1]![0]!.instanceId)).toThrow()
    expect(game).toEqual(before)
  })
})
