import type { SkillDefinition } from '@skill-mahjong/cards'

const shortRules: Readonly<Record<string, string>> = {
  '01': '私下随机看一名对手的 2 张暗手牌。',
  '02': '看牌墙顶 3 张，选 1 张摸入，其余原序放回。',
  '03': '私下看对手全部暗手牌，直到他下次出牌。',
  '04': '重排牌墙顶 5 张，再正常摸牌。',
  '05': '私下看别人即将摸到的牌，保持原样。',
  '06': '让一名对手告知是否听牌，以及所听的牌。',
  '07': '指定一种麻将牌，所有人报出暗手中的张数。',
  '08': '其余三人各随机亮 2 张暗手牌，直到你的下回合。',
  '09': '随机拿对手 1 张暗手牌，再选自己的 1 张给他。',
  '10': '自选 2 张暗手牌移入废牌区，再补摸 2 张。',
  '11': '和暗手牌数量相同的对手交换整手。',
  '12': '指定 1 张万能牌，打出或换走即失效。',
  '13': '指定任意两人，各随机交换 1 张暗手牌。',
  '14': '取回牌河中 1 张仍可取的牌，再废弃自己 1 张。',
  '15': '对手选 1 张给你，你再选 1 张还给他。',
  '16': '自选 1～3 张放到牌墙底，再摸相同张数。',
  '17': '指定一人禁用技能，直到其下回合结束。',
  '18': '指定一人跳过下次摸打，仍可吃碰杠胡。',
  '19': '反转整局的轮转和吃牌方向。',
  '20': '指定一人的下次出牌由你盲选。',
  '21': '其余三人禁用技能，直到你的下回合开始。',
  '22': '让一人亮出全部暗手牌，直到他下次出牌。',
  '23': '接下来打出的 2 张牌不能吃碰杠，仍可胡。',
  '24': '指定一人和一种牌，他下次出牌有就得打。',
  '25': '免疫本次对你的影响，不可拆分时整体取消。',
  '26': '把可反弹的单体技能弹回原施放者。',
  '27': '把指向你的单体技能转给另一名合法玩家。',
  '28': '为他人可转移的单体技能改指定目标。',
  '29': '取消任意待结算技能，包括神话牌。',
  '30': '把指向你的技能转给物理右手边的玩家。',
  '31': '抢先使用 1 张主动牌，再校验原技能。',
  '32': '复制上一张成功结算的非反制技能，重选目标。',
  '33': '全员顺时针传递暗手牌，张数不等时按最少者。',
  '34': '全员各随机弃 2 张暗手牌，再补摸 2 张。',
  '35': '各随机给物理左手边的玩家 1 张暗手牌。',
  '36': '下一次摸牌前，重做可回溯的上一回合摸打。',
  '37': '取消原技能，其他三人各随机弃 1 张再补 1 张。',
  '38': '直接获胜，可被无懈可击或王炸取消。',
  '39': '对手各随机给你 1 张，你选 3 张分别还回。',
  '40': '三选一。尝试万能胡牌、放逐一人或交换余牌。',
}

export function shortRule(card: SkillDefinition): string {
  return shortRules[card.id] ?? card.description
}

export const categoryMarks: Record<SkillDefinition['category'], string> = {
  信息操控: '窥',
  牌面操控: '换',
  行动控制: '控',
  反制与复制: '反',
  混沌: '命',
}

// 视觉改版期间，把 v0.1 卡表临时映射到 v0.2 的七类与范围（见 docs/card-design.md）。
// 卡表 v0.2 落地后，类别与范围应改由 packages/cards 直接提供。
export type CardClass = '窥' | '换' | '控' | '咒' | '反' | '命' | '蓄'
export type CardScope = '自' | '单' | '全'

export const cardClasses: readonly CardClass[] = ['窥', '换', '控', '咒', '反', '命', '蓄']
export const cardScopes: readonly CardScope[] = ['自', '单', '全']

const interimLayout: Readonly<Record<string, readonly [CardClass, CardScope]>> = {
  '01': ['窥', '单'], '02': ['窥', '自'], '03': ['窥', '单'], '04': ['窥', '自'],
  '05': ['窥', '单'], '06': ['窥', '单'], '07': ['窥', '全'], '08': ['窥', '全'],
  '09': ['换', '单'], '10': ['换', '自'], '11': ['换', '单'], '12': ['换', '自'],
  '13': ['换', '单'], '14': ['换', '自'], '15': ['换', '单'], '16': ['换', '自'],
  '17': ['控', '单'], '18': ['控', '单'], '19': ['控', '全'], '20': ['控', '单'],
  '21': ['控', '全'], '22': ['窥', '单'], '23': ['控', '全'], '24': ['控', '单'],
  '25': ['反', '自'], '26': ['反', '单'], '27': ['反', '单'], '28': ['反', '单'],
  '29': ['反', '单'], '30': ['反', '单'], '31': ['反', '单'], '32': ['反', '自'],
  '33': ['换', '全'], '34': ['换', '全'], '35': ['换', '全'], '36': ['控', '全'],
  '37': ['反', '全'], '38': ['命', '自'], '39': ['换', '全'], '40': ['命', '自'],
}

export function cardClass(card: SkillDefinition): CardClass {
  return interimLayout[card.id]?.[0] ?? (categoryMarks[card.category] as CardClass)
}

export function cardScope(card: SkillDefinition): CardScope {
  return interimLayout[card.id]?.[1] ?? '单'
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
  自己回合开始: '回合开始',
  '自己摸牌后、出牌前': '摸牌后',
  他人摸牌前: '他人摸牌前',
  '上回合结束后、下一次摸牌前': '回合之间',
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
  active: '主动', response: '反制', sustained: '持续', special: '特殊',
}
