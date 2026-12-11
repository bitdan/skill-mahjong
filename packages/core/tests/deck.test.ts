import { describe, expect, it } from 'vitest'
import { assertPoolCanDeal, discardCard, makeDeckState, takeCards } from '../src/deck.ts'

const keepOrder = () => 0.9999

describe('skill deck', () => {
  it('deals two different physical cards to each seat, leaving 72 of the 80', () => {
    const game = makeDeckState({ mode: 'classic' }, 'round-1', 4, 2, keepOrder)
    expect(game.deck).toHaveLength(72)
    expect(game.hands.map((hand) => hand.length)).toEqual([2, 2, 2, 2])
    const cards = [...game.deck, ...game.hands.flat()]
    expect(new Set(cards.map((card) => card.instanceId)).size).toBe(80)
    expect(new Set(cards.map((card) => card.skillId)).size).toBe(40)
    expect(game.discardPile).toEqual([])
  })

  it('shuffles without changing the number of cards or mixing game IDs', () => {
    const pool = { mode: 'chaos' } as const
    const first = makeDeckState(pool, 'round-1', 4, 0, keepOrder)
    const second = makeDeckState(pool, 'round-2', 4, 0, () => 0)
    expect(second.deck.map((card) => card.skillId)).not.toEqual(first.deck.map((card) => card.skillId))
    expect(new Set(second.deck.map((card) => card.skillId)).size).toBe(40)
    expect(second.deck.some((card) => first.deck.some((previous) => previous.instanceId === card.instanceId)))
      .toBe(false)
  })

  it('reshuffles only the discarded cards and gracefully reports an empty pool', () => {
    const initial = makeDeckState({ mode: 'custom', copies: { '01': 2 } }, 'round', 2, 1, keepOrder)
    const [discarded, held] = initial.hands.flat()
    if (!discarded || !held) throw new Error('Expected two dealt cards')

    const empty = takeCards(initial, 1, 1, keepOrder)
    expect(empty.drawn).toEqual([])
    expect(empty.state).toBe(initial)

    const withDiscard = discardCard(initial, 0, discarded.instanceId)
    const refilled = takeCards(withDiscard, 1, 2, keepOrder)
    expect(refilled.drawn).toEqual([discarded])
    expect(refilled.state.hands).toEqual([[], [held, discarded]])
    expect(refilled.state.discardPile).toEqual([])
    expect(initial.hands).toEqual([[discarded], [held]])
  })

  it('rejects undersized and invalid pools and leaves the original hand alone on an illegal discard', () => {
    expect(() => assertPoolCanDeal({ mode: 'custom', copies: { '01': 7 } }, 4, 2))
      .toThrow('卡池至少需要 8 张')
    expect(() => assertPoolCanDeal({ mode: 'custom', copies: { '41': 10 } }, 4, 2)).toThrow()
    const game = makeDeckState({ mode: 'chaos' }, 'round', 4, 2, keepOrder)
    const before = structuredClone(game)
    expect(() => discardCard(game, 0, game.hands[1]![0]!.instanceId)).toThrow()
    expect(game).toEqual(before)
  })
})
