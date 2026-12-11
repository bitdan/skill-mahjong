import { describe, expect, it } from 'vitest'
import { defaultSettings } from '@skill-mahjong/shared'
import type { RoomSettings } from '@skill-mahjong/shared'
import { applyGameAction, projectGame, releaseSeat, seatNewcomer, startGame } from '../src/index.ts'
import type { GameContext, GameState } from '../src/index.ts'

const simple: RoomSettings = { ...defaultSettings, omens: false }

function context(): GameContext {
  let next = 0
  return { now: 1000, random: () => 0, id: () => `id-${next++}` }
}

const total = (game: GameState) =>
  game.deck.length + game.discardPile.length + game.placed.length + game.hands.reduce((sum, hand) => sum + hand.length, 0)

describe('game', () => {
  it('keeps only recent logs and sends the last 30', () => {
    const ctx = context()
    let game = startGame(simple, ctx)
    // 一张牌来回交 250 次，一局里不可能有这么多记录
    for (let index = 0; index < 250; index++) {
      const from = index % 2 === 0 ? 0 : 1
      const card = game.hands[from]![0]!
      game = applyGameAction(game, from, { type: 'give', cardInstanceId: card.instanceId, seat: from === 0 ? 1 : 0 }, ctx)
    }
    expect(game.logs).toHaveLength(200)
    const view = projectGame(game, 1)
    expect(view.logs).toHaveLength(30)
    expect(view.logs.at(-1)).toEqual(game.logs.at(-1))
  })

  it('lets anyone draw, show, place, give and take cards without turns or confirmations', () => {
    const ctx = context()
    let game = startGame(simple, ctx)
    const cards = total(game)
    expect(game.hands.map((hand) => hand.length)).toEqual([2, 2, 2, 2])

    // 不是自己的回合也能摸牌
    game = applyGameAction(game, 2, { type: 'draw' }, ctx)
    expect(game.hands[2]).toHaveLength(3)

    const shown = game.hands[1]![0]!
    game = applyGameAction(game, 1, { type: 'show', cardInstanceId: shown.instanceId, target: 3 }, ctx)
    expect(game.lastShown).toMatchObject({ skillId: shown.skillId, seat: 1, target: 3 })
    expect(projectGame(game, 0).lastShown?.skillId).toBe(shown.skillId)

    const bomb = game.hands[0]![0]!
    game = applyGameAction(game, 0, { type: 'place', cardInstanceId: bomb.instanceId, seat: 3 }, ctx)
    expect(projectGame(game, 2).placed).toEqual([{ id: game.placed[0]!.id, skillId: bomb.skillId, seat: 3, by: 0 }])
    game = applyGameAction(game, 3, { type: 'unplace', placedId: game.placed[0]!.id }, ctx)
    expect(game.placed).toEqual([])

    const gift = game.hands[2]![0]!
    game = applyGameAction(game, 2, { type: 'give', cardInstanceId: gift.instanceId, seat: 0 }, ctx)
    expect(game.hands[0]!.some((card) => card.instanceId === gift.instanceId)).toBe(true)
    game = applyGameAction(game, 3, { type: 'take', seat: 0 }, ctx)
    expect(game.hands.map((hand) => hand.length)).toEqual([1, 1, 2, 3])
    expect(total(game)).toBe(cards)
  })

  it('rejects empty hands and cards not held', () => {
    const ctx = context()
    const game = startGame({ ...simple, initialCards: 0 }, ctx)
    expect(() => applyGameAction(game, 0, { type: 'take', seat: 1 }, ctx)).toThrow('没有技能牌')
    expect(() => applyGameAction(game, 0, { type: 'give', cardInstanceId: 'missing', seat: 1 }, ctx)).toThrow('不在你的手牌')
  })

  it('flips an omen, frees a seat and deals a newcomer back in', () => {
    const ctx = context()
    let game = startGame({ ...defaultSettings, fixedOmen: 'harvest' }, ctx)
    expect(game.omen).toBe('harvest')
    const before = total(game)
    game = releaseSeat(game, 1, ctx, '离开了房间')
    expect(game.hands[1]).toEqual([])
    expect(game.discardPile).toHaveLength(2)
    game = seatNewcomer(game, 1, ctx)
    expect(game.hands[1]).toHaveLength(2)
    expect(total(game)).toBe(before)
  })
})
