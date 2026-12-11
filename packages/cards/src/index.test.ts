import { describe, expect, it } from 'vitest'
import { CARD_CATALOG_VERSION, cards, getCard } from './index.ts'

const names = [
  '给我看看', '天选之牌', '火眼金睛', '透视牌墙', '顺风耳', '读心术', '记牌大师', '全员曝光',
  '横刀夺爱', '飞沙走石', '偷天换日', '移花接木', '乾坤大挪移', '借花献佛', '强制交易', '以旧换新',
  '禁言令', '罚站令', '逆转乾坤', '定身符', '全场禁技', '明牌审判', '牌河封锁', '强制出牌',
  '护身符', '以牙还牙', '金蝉脱壳', '反客为主', '无懈可击', '替身木偶', '先发制人', '复读机',
  '大洗牌', '众生平等', '天下大乱', '时间回溯', '王炸', '天胡降临', '众叛亲离', '神之一手',
]

const effectKeys = [
  'peek-concealed-tiles', 'choose-wall-draw', 'inspect-concealed-hand', 'reorder-wall-top',
  'peek-opponent-draw', 'reveal-ready-hand', 'count-tile-in-hands', 'expose-opponent-tiles',
  'take-random-tile', 'discard-two-redraw', 'exchange-concealed-hands', 'make-wildcard',
  'swap-random-tiles', 'retrieve-discard', 'trade-chosen-tiles', 'replace-concealed-tiles',
  'silence-player', 'skip-next-turn', 'reverse-turn-order', 'choose-blind-discard',
  'silence-opponents', 'reveal-concealed-hand', 'lock-river-claims', 'force-tile-discard',
  'protect-target', 'reflect-skill', 'redirect-from-self', 'redirect-skill', 'cancel-skill',
  'redirect-to-physical-right', 'insert-active-skill', 'copy-last-skill',
  'rotate-concealed-hands', 'everyone-discard-redraw', 'pass-random-tile-left', 'rewind-turn',
  'cancel-and-redraw', 'win-immediately', 'exchange-with-opponents', 'choose-mythic-effect',
]

describe('v0.1 card catalog', () => {
  it('preserves each numbered card and its stable name', () => {
    expect(CARD_CATALOG_VERSION).toBe('0.1')
    expect(cards.map(({ id, name }) => [id, name])).toEqual(
      names.map((name, index) => [String(index + 1).padStart(2, '0'), name]),
    )
    for (const card of cards) {
      expect(getCard(card.id)).toBe(card)
    }
    expect(getCard('1')).toBeUndefined()
    expect(getCard('41')).toBeUndefined()
  })

  it('preserves the exact classic quantities and 80-card breakdown', () => {
    expect(cards.map(({ copies }) => copies)).toEqual([
      4, 3, 2, 2, 3, 2, 3, 2,
      3, 4, 1, 2, 3, 3, 2, 4,
      3, 1, 1, 2, 1, 2, 2, 2,
      4, 1, 2, 1, 1, 3, 1, 1,
      1, 1, 2, 1, 1, 1, 1, 1,
    ])
    expect(cards.reduce((total, card) => total + card.copies, 0)).toBe(80)
    expect([1, 2, 3, 4].map((copies) => cards.filter((card) => card.copies === copies).length)).toEqual([16, 12, 8, 4])
  })

  it('keeps eight definitions per category and the specified instance counts', () => {
    const expected = [
      ['信息操控', 21], ['牌面操控', 22], ['行动控制', 14], ['反制与复制', 14], ['混沌', 9],
    ] as const
    for (const [category, copies] of expected) {
      const group = cards.filter((card) => card.category === category)
      expect(group).toHaveLength(8)
      expect(group.reduce((total, card) => total + card.copies, 0)).toBe(copies)
    }
  })

  it('preserves unique stable effect keys usable by handlers', () => {
    const actual = cards.map((card) => card.effectKey)
    expect(actual).toEqual(effectKeys)
    expect(new Set(actual).size).toBe(40)
    for (const key of actual) {
      expect(key).toMatch(/^[a-z]+(?:-[a-z]+)*$/)
    }
  })

  it('identifies 王炸 as a response and 复读机 as an active skill', () => {
    expect(cards.filter((card) => card.type === 'response').map((card) => card.id)).toEqual([
      '25', '26', '27', '28', '29', '30', '31', '37',
    ])
    expect(getCard('32')?.type).toBe('active')
  })
})
