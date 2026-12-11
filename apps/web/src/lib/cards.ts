import { skillCategories, skillScopes } from '@skill-mahjong/cards'
import type { SkillCategory, SkillDefinition, SkillScope } from '@skill-mahjong/cards'

// 卡面信息直接来自卡表 v0.2（packages/cards）。
export type CardClass = SkillCategory
export type CardScope = SkillScope

export const cardClasses = skillCategories
export const cardScopes = skillScopes

export const classNames: Record<CardClass, string> = {
  窥: '看牌', 换: '换牌', 控: '卡人', 咒: '埋雷', 反: '反制', 命: '胜负', 蓄: '蓄力',
}

export function shortRule(card: SkillDefinition): string {
  return card.summary
}

export function cardClass(card: SkillDefinition): CardClass {
  return card.category
}

export function cardScope(card: SkillDefinition): CardScope {
  return card.scope
}

export type CardKind = 'active' | 'sustained' | 'response'

export function cardKind(card: SkillDefinition): CardKind {
  if (card.type === 'response') return 'response'
  if (card.type === 'sustained') return 'sustained'
  return 'active'
}

const timingLabels: Readonly<Record<string, string>> = {
  自己出牌前: '出牌前',
  自己摸牌前: '摸牌前',
  任意时机: '随时',
}

export function timingLabel(card: SkillDefinition): string {
  if (card.type === 'response') return '响应 · 随时'
  const timing = timingLabels[card.timing] ?? (card.timing.startsWith('自己回合') ? '自己回合' : card.timing)
  return card.type === 'sustained' ? `${timing} · 持续` : timing
}

export const rarityStyles: Record<SkillDefinition['rarity'], string> = {
  普通: 'common', 稀有: 'rare', 史诗: 'epic', 传说: 'legend', 神话: 'mythic',
}

export const typeNames: Record<SkillDefinition['type'], string> = {
  active: '主动', response: '反制', sustained: '持续', special: '随时',
}
