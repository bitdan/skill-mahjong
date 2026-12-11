import { cards } from '@skill-mahjong/cards'
import { poolSchema } from '@skill-mahjong/shared'
import type { CardInstance, PoolConfig } from '@skill-mahjong/shared'
import { requireRule } from './errors.ts'

export interface DeckState {
  deck: CardInstance[]
  discardPile: CardInstance[]
  hands: CardInstance[][]
}

function copiesInPool(pool: PoolConfig, card: (typeof cards)[number]): number {
  switch (pool.mode) {
    case 'classic': return card.copies
    case 'chaos': return 1
    case 'custom': return pool.copies[card.id] ?? 0
  }
}

export function assertPoolCanDeal(pool: PoolConfig, playerCount: number, initialCards: number) {
  requireRule(Number.isInteger(playerCount) && playerCount >= 1 && playerCount <= 4,
    'INVALID_POOL', '玩家人数必须为 1 至 4')
  requireRule(Number.isInteger(initialCards) && initialCards >= 0, 'INVALID_POOL', '初始发牌数无效')
  requireRule(poolSchema.safeParse(pool).success, 'INVALID_POOL', '卡池配置无效')
  const minimum = Math.max(1, playerCount * initialCards)
  const total = cards.reduce((sum, card) => sum + copiesInPool(pool, card), 0)
  requireRule(total >= minimum, 'INVALID_POOL', `卡池至少需要 ${minimum} 张`)
}

export function shuffleCards<T>(cards: readonly T[], random: () => number): T[] {
  const shuffled = [...cards]
  for (let last = shuffled.length - 1; last > 0; last--) {
    const pick = Math.floor(random() * (last + 1))
    const lastCard = shuffled[last]!
    shuffled[last] = shuffled[pick]!
    shuffled[pick] = lastCard
  }
  return shuffled
}

// initialCards 可以是统一张数，也可以按座位给出（下局奖励会让各人起手张数不同）。
// kept 是上一局"留一手"保留下来的技能编号，会从新牌堆里取出对应的一张。
export function makeDeckState(
  pool: PoolConfig,
  deckId: string,
  playerCount: number,
  initialCards: number | readonly number[],
  random = Math.random,
  kept: readonly (string | null)[] = [],
): DeckState {
  const counts = Array.from({ length: playerCount }, (_, seat) =>
    Math.max(0, typeof initialCards === 'number' ? initialCards : initialCards[seat] ?? 0))
  assertPoolCanDeal(pool, playerCount, Math.min(...counts))
  const deck = shuffleCards(cards.flatMap((card) => Array.from({ length: copiesInPool(pool, card) },
    (_, index) => ({ skillId: card.id, instanceId: `${deckId}:${card.id}:${index + 1}` }))), random)
  const hands = Array.from({ length: playerCount }, () => [] as CardInstance[])
  kept.forEach((skillId, seat) => {
    if (!skillId || !hands[seat]) return
    const index = deck.findIndex((card) => card.skillId === skillId)
    hands[seat].push(index === -1 ? { skillId, instanceId: `${deckId}:${skillId}:kept:${seat}` } : deck.splice(index, 1)[0]!)
  })
  for (let round = 0; round < Math.max(...counts); round++) {
    hands.forEach((hand, seat) => {
      if (round < counts[seat]! && deck.length) hand.push(deck.shift()!)
    })
  }
  return { deck, hands, discardPile: [] }
}

function handAt(state: DeckState, handIndex: number) {
  const hand = state.hands[handIndex]
  requireRule(hand, 'INVALID_SEAT', '座位无效')
  return hand
}

// 一局只用一副牌：牌堆抽完就没有了，弃牌不会洗回。
export function takeCards(state: DeckState, handIndex: number, count: number) {
  const hand = handAt(state, handIndex)
  requireRule(Number.isInteger(count) && count >= 0, 'INVALID_COUNT', '抽牌数无效')
  const drawn = state.deck.slice(0, count)
  if (!drawn.length) return { state, drawn }
  const hands = [...state.hands]
  hands[handIndex] = [...hand, ...drawn]
  return { state: { deck: state.deck.slice(drawn.length), hands, discardPile: state.discardPile }, drawn }
}

export function discardCard(state: DeckState, handIndex: number, instanceId: string): DeckState {
  const hand = handAt(state, handIndex)
  const card = hand.find((candidate) => candidate.instanceId === instanceId)
  requireRule(card, 'CARD_NOT_HELD', '这张技能牌不在你的手牌中')
  const hands = [...state.hands]
  hands[handIndex] = hand.filter((candidate) => candidate.instanceId !== instanceId)
  return { ...state, hands, discardPile: [...state.discardPile, card] }
}
