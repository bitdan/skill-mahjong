import { describe, expect, it } from 'vitest'
import { CARD_CATALOG_VERSION, cardIdByKey, cards, getCard, rarityCopies, skillCategories } from './index.ts'

const names = [
  '给我看看', '天选之牌', '明牌审判', '读心术', '全员曝光',
  '以旧换新', '横刀夺爱', '移花接木', '借花献佛', '天下大乱', '偷天换日', '大洗牌', '万物皆可胡',
  '禁言令', '定身符', '罚站令', '嘲讽', '封门令', '换座', '逆转乾坤', '全场禁技', '连环令',
  '吸血', '诅咒之牌', '定时炸弹', '镜像',
  '护身符', '甩锅', '复读机', '以牙还牙', '无懈可击', '王炸',
  '背锅侠', '结盟契约', '天胡预言',
  '养精蓄锐', '预言家', '留一手',
]

describe('v0.2 card catalog', () => {
  it('numbers the 38 cards in class order', () => {
    expect(CARD_CATALOG_VERSION).toBe('0.2')
    expect(cards.map(({ id, name }) => [id, name])).toEqual(
      names.map((name, index) => [String(index + 1).padStart(2, '0'), name]),
    )
    for (const card of cards) expect(getCard(card.id)).toBe(card)
    expect(getCard('39')).toBeUndefined()
  })

  it('derives copies from rarity and totals 91 cards', () => {
    for (const card of cards) expect(card.copies).toBe(rarityCopies[card.rarity])
    expect(cards.reduce((total, card) => total + card.copies, 0)).toBe(91)
  })

  it('keeps the agreed class breakdown', () => {
    const expected = { 窥: [5, 14], 换: [8, 19], 控: [9, 21], 咒: [4, 10], 反: [6, 14], 命: [3, 6], 蓄: [3, 7] }
    for (const category of skillCategories) {
      const group = cards.filter((card) => card.category === category)
      expect([group.length, group.reduce((total, card) => total + card.copies, 0)]).toEqual(expected[category])
    }
  })

  it('has unique effect keys that resolve back to their card', () => {
    expect(new Set(cards.map((card) => card.effectKey)).size).toBe(38)
    for (const card of cards) expect(cardIdByKey(card.effectKey)).toBe(card.id)
  })

  it('marks exactly the five counters as responses', () => {
    expect(cards.filter((card) => card.type === 'response').map((card) => card.name))
      .toEqual(['护身符', '甩锅', '以牙还牙', '无懈可击', '王炸'])
    expect(cards.filter((card) => card.type === 'special').map((card) => card.name)).toEqual(['背锅侠', '预言家'])
  })

  it('keeps card-face summaries short', () => {
    for (const card of cards) expect(card.summary.length).toBeLessThanOrEqual(30)
  })
})
