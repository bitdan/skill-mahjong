import { cards } from '@skill-mahjong/cards'
import type { PoolConfig } from '@skill-mahjong/shared'

export const poolNames: Record<PoolConfig['mode'], string> = {
  classic: '经典', chaos: '混沌', custom: '自定义',
}

export function configuredCopies(pool: PoolConfig, id: string): number {
  const card = cards.find((entry) => entry.id === id)
  if (!card) return 0
  if (pool.mode === 'chaos') return 1
  if (pool.mode === 'custom') return pool.copies[id] ?? 0
  return card.copies
}

export function poolSize(pool: PoolConfig): number {
  return cards.reduce((total, card) => total + configuredCopies(pool, card.id), 0)
}

export function editablePool(pool: PoolConfig): Extract<PoolConfig, { mode: 'custom' }> {
  return {
    mode: 'custom',
    copies: Object.fromEntries(cards.map((card) => [card.id, configuredCopies(pool, card.id)])),
  }
}
