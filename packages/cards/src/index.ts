// 卡表 v0.2：七类、三种范围，38 种 91 张。设计依据见 docs/card-design.md。
export type SkillCategory = '窥' | '换' | '控' | '咒' | '反' | '命' | '蓄'
export type SkillScope = '自' | '单' | '全'
// active：自己回合主动使用；sustained：结算后留下持续效果；response：只在反制窗口使用；
// special：可在他人回合使用的特殊时机牌。
export type SkillType = 'active' | 'response' | 'sustained' | 'special'
export type SkillRarity = '普通' | '稀有' | '史诗' | '传说' | '神话'

export interface SkillDefinition {
  readonly id: string
  readonly name: string
  readonly category: SkillCategory
  readonly scope: SkillScope
  readonly family: string
  readonly type: SkillType
  readonly rarity: SkillRarity
  readonly copies: number
  readonly timing: string
  readonly target: string
  readonly effectKey: string
  readonly summary: string
  readonly description: string
  readonly counterRules: string
  readonly duration?: string
}

export const CARD_CATALOG_VERSION = '0.2'

export const skillCategories: readonly SkillCategory[] = ['窥', '换', '控', '咒', '反', '命', '蓄']
export const skillScopes: readonly SkillScope[] = ['自', '单', '全']
export const rarityCopies: Readonly<Record<SkillRarity, number>> = { 普通: 4, 稀有: 3, 史诗: 2, 传说: 1, 神话: 1 }

const cancelable = '可被无懈可击或王炸取消。'
const single = '目标可用护身符免疫、以牙还牙反弹或甩锅转移；无懈可击或王炸可取消。'
const separable = '可拆分：护身符只免疫自己那份；无懈可击或王炸可取消整张牌。'
const inseparable = '不可拆分：任一目标的护身符会取消整张牌；也可被无懈可击或王炸取消。'
const response = '反制牌，可以继续被反制。'

type Draft = Omit<SkillDefinition, 'id' | 'copies'>

const drafts: readonly Draft[] = [
  // 窥
  {
    name: '给我看看', category: '窥', scope: '单', family: '看暗牌', type: 'active', rarity: '普通',
    timing: '自己出牌前', target: '一名对手', effectKey: 'peek-concealed-tiles',
    summary: '私下随机看一名对手 2 张暗牌。',
    description: '指定一名对手，私下随机查看其 2 张暗手牌。', counterRules: single,
  },
  {
    name: '天选之牌', category: '窥', scope: '自', family: '看牌墙', type: 'active', rarity: '稀有',
    timing: '自己摸牌前', target: '牌墙顶部 3 张', effectKey: 'choose-wall-draw',
    summary: '看牌墙顶 3 张，挑 1 张作为本次摸牌。',
    description: '查看牌墙顶部 3 张，选 1 张作为本次摸牌，其余按原顺序放回。', counterRules: cancelable,
  },
  {
    name: '明牌审判', category: '窥', scope: '单', family: '看暗牌', type: 'sustained', rarity: '稀有',
    timing: '自己出牌前', target: '一名对手', effectKey: 'reveal-concealed-hand',
    summary: '一名对手公开全部暗牌，直到他下次出牌。',
    description: '指定一名对手公开全部暗手牌，直至其下次出牌完成。', counterRules: single,
    duration: '直至目标下次出牌完成',
  },
  {
    name: '读心术', category: '窥', scope: '单', family: '问听牌', type: 'active', rarity: '史诗',
    timing: '自己出牌前', target: '一名对手', effectKey: 'reveal-ready-hand',
    summary: '对手当众如实回答：听没听牌、听哪几张。',
    description: '指定一名对手如实告知是否听牌，以及所有听牌。', counterRules: single,
  },
  {
    name: '全员曝光', category: '窥', scope: '全', family: '看暗牌', type: 'sustained', rarity: '史诗',
    timing: '自己出牌前', target: '其他三人', effectKey: 'expose-opponent-tiles',
    summary: '其他三人各公开 2 张暗牌，直到你下回合。',
    description: '其他三人各随机公开 2 张暗手牌，直到你的下一个回合开始。', counterRules: separable,
    duration: '直到你的下一个回合开始',
  },
  // 换
  {
    name: '以旧换新', category: '换', scope: '自', family: '重摸', type: 'active', rarity: '普通',
    timing: '自己出牌前', target: '自己的 1～3 张暗手牌', effectKey: 'replace-concealed-tiles',
    summary: '1～3 张暗牌放回牌墙底，重摸同样张数。',
    description: '任选 1～3 张暗手牌放回牌墙底，再从牌墙顶部摸相同数量。', counterRules: cancelable,
  },
  {
    name: '横刀夺爱', category: '换', scope: '单', family: '交换 1 张', type: 'active', rarity: '稀有',
    timing: '自己出牌前', target: '一名对手', effectKey: 'take-random-tile',
    summary: '随机抢对手 1 张暗牌，再还他 1 张。',
    description: '随机夺取一名对手 1 张暗手牌，再任选自己 1 张交给对方。', counterRules: single,
  },
  {
    name: '移花接木', category: '换', scope: '自', family: '万能牌', type: 'sustained', rarity: '稀有',
    timing: '自己出牌前', target: '自己的 1 张牌', effectKey: 'make-wildcard',
    summary: '指定自己 1 张牌变成万能牌。',
    description: '指定自己 1 张牌变为万能牌，直至被打出、交换或本局结束。', counterRules: cancelable,
    duration: '直至该牌被打出、交换或本局结束',
  },
  {
    name: '借花献佛', category: '换', scope: '自', family: '捡弃牌', type: 'active', rarity: '稀有',
    timing: '自己出牌前', target: '牌河中 1 张弃牌', effectKey: 'retrieve-discard',
    summary: '从牌河捡回 1 张弃牌，再废掉自己 1 张。',
    description: '从牌河取回 1 张未被碰杠取走的弃牌，再将自己 1 张牌放入废牌区。', counterRules: cancelable,
  },
  {
    name: '天下大乱', category: '换', scope: '全', family: '交换 1 张', type: 'active', rarity: '史诗',
    timing: '自己出牌前', target: '全体玩家', effectKey: 'pass-random-tile',
    summary: '每人随机抽 1 张暗牌传给下家。',
    description: '每人随机抽 1 张暗手牌，同时交给下家。', counterRules: inseparable,
  },
  {
    name: '偷天换日', category: '换', scope: '单', family: '交换整手', type: 'active', rarity: '史诗',
    timing: '自己摸牌前', target: '暗手牌数量相同的一名对手', effectKey: 'exchange-concealed-hands',
    summary: '与暗牌数量相同的对手交换整手暗牌。',
    description: '与暗手牌数量相同的一名对手交换全部暗手牌，人不动。', counterRules: single,
  },
  {
    name: '大洗牌', category: '换', scope: '全', family: '交换整手', type: 'active', rarity: '传说',
    timing: '自己摸牌前', target: '全体玩家', effectKey: 'rotate-concealed-hands',
    summary: '全员整手暗牌传给下家。',
    description: '全员整手暗手牌传给下家；数量不同时，各随机传递四人暗手牌数量的最小值。', counterRules: inseparable,
  },
  {
    name: '万物皆可胡', category: '换', scope: '自', family: '万能牌', type: 'sustained', rarity: '神话',
    timing: '自己出牌前', target: '自己的 2 张暗手牌', effectKey: 'make-two-wildcards',
    summary: '本局任选 2 张暗牌视为万能牌，仍要正常胡。',
    description: '持续到本局结束，任选自己 2 张暗手牌视为万能牌，仍需正常胡牌。', counterRules: cancelable,
    duration: '本局结束',
  },
  // 控
  {
    name: '禁言令', category: '控', scope: '单', family: '禁技能', type: 'sustained', rarity: '普通',
    timing: '自己出牌前', target: '一名玩家', effectKey: 'silence-player',
    summary: '一人到他下回合结束前不能用技能。',
    description: '指定一人，直到其下一个回合结束前不能使用任何技能，包括反制。', counterRules: single,
    duration: '直到目标下一个回合结束',
  },
  {
    name: '定身符', category: '控', scope: '单', family: '限制出牌', type: 'sustained', rarity: '稀有',
    timing: '自己出牌前', target: '一名对手', effectKey: 'choose-blind-discard',
    summary: '对手下次出的牌，由你盲选。',
    description: '指定一名对手，其下次出牌由你盲选其一张暗手牌。', counterRules: single,
    duration: '直至目标下次出牌',
  },
  {
    name: '罚站令', category: '控', scope: '单', family: '跳过回合', type: 'sustained', rarity: '稀有',
    timing: '自己出牌前', target: '一名玩家', effectKey: 'skip-next-turn',
    summary: '一人跳过下一回合，仍可碰杠胡。',
    description: '指定一人跳过其下一次正常摸牌、出牌回合，仍允许碰杠胡。', counterRules: single,
    duration: '目标下一次正常回合',
  },
  {
    name: '嘲讽', category: '控', scope: '单', family: '强制目标', type: 'sustained', rarity: '稀有',
    timing: '自己出牌前', target: '一名对手', effectKey: 'taunt-player',
    summary: '对手下一个技能只能以你为目标。',
    description: '指定一名对手，其下一个需要指定目标的技能只能以你为目标。', counterRules: single,
    duration: '直至目标下次使用技能',
  },
  {
    name: '封门令', category: '控', scope: '全', family: '限制出牌', type: 'sustained', rarity: '史诗',
    timing: '自己出牌前', target: '全场及一门花色', effectKey: 'seal-suit',
    summary: '一圈内全场不能打出指定的一门。',
    description: '指定万、条、筒其中一门，接下来一圈内全场不能打出这一门。', counterRules: cancelable,
    duration: '接下来四个回合',
  },
  {
    name: '换座', category: '控', scope: '单', family: '改顺序', type: 'active', rarity: '史诗',
    timing: '自己出牌前', target: '一名对手', effectKey: 'swap-seats',
    summary: '和一人交换座位，各自带着自己的牌走。',
    description: '与一名对手交换座位，各自带着自己的牌，出牌顺序与上下家随之改变。',
    counterRules: '目标可用护身符免疫或甩锅转移；无懈可击或王炸可取消。',
  },
  {
    name: '逆转乾坤', category: '控', scope: '全', family: '改顺序', type: 'sustained', rarity: '史诗',
    timing: '自己摸牌前', target: '全场出牌顺序', effectKey: 'reverse-turn-order',
    summary: '反转出牌顺序，持续整局。',
    description: '反转出牌顺序，持续整局；再次使用可反转回来。', counterRules: cancelable,
    duration: '本局结束或再次反转',
  },
  {
    name: '全场禁技', category: '控', scope: '全', family: '禁技能', type: 'sustained', rarity: '传说',
    timing: '自己出牌前', target: '其他三人', effectKey: 'silence-opponents',
    summary: '其他人不能用技能，直到你下回合。',
    description: '除自己外全部玩家不能使用任何技能，直到自己下次回合开始。', counterRules: separable,
    duration: '直到你的下一个回合开始',
  },
  {
    name: '连环令', category: '控', scope: '全', family: '跳过回合', type: 'active', rarity: '传说',
    timing: '自己出牌前', target: '其他三人', effectKey: 'take-extra-turn',
    summary: '其他人全部跳过，你立刻再走一回合。',
    description: '本回合结束后，其他人全部跳过，你立刻再进行一个回合。', counterRules: cancelable,
  },
  // 咒
  {
    name: '吸血', category: '咒', scope: '自', family: '触发后惩罚', type: 'sustained', rarity: '稀有',
    timing: '自己出牌前', target: '自己', effectKey: 'drain-on-claim',
    summary: '本局谁碰杠你的牌，你就抽他 1 张技能牌。',
    description: '本局谁碰或杠你打出的牌，你就从他手里随机抽 1 张技能牌。', counterRules: cancelable,
    duration: '本局结束',
  },
  {
    name: '诅咒之牌', category: '咒', scope: '全', family: '触发后惩罚', type: 'sustained', rarity: '稀有',
    timing: '自己出牌前', target: '全场及一种麻将牌', effectKey: 'curse-tile',
    summary: '一圈内谁打出指定的牌，谁被你抽 1 张技能牌。',
    description: '指定一种麻将牌，接下来一圈内谁打出它，你就从他手里随机抽 1 张技能牌。', counterRules: cancelable,
    duration: '接下来四个回合',
  },
  {
    name: '定时炸弹', category: '咒', scope: '单', family: '触发后惩罚', type: 'sustained', rarity: '史诗',
    timing: '自己出牌前', target: '一名对手', effectKey: 'time-bomb',
    summary: '炸弹每回合传给下家，3 圈后炸到谁谁倒霉。',
    description: '放在一名对手面前，每回合结束传给下家；三圈后炸弹在谁面前，谁跳过一回合并随机弃 1 张技能牌。',
    counterRules: single, duration: '十二个回合',
  },
  {
    name: '镜像', category: '咒', scope: '自', family: '一起承受', type: 'sustained', rarity: '史诗',
    timing: '自己出牌前', target: '自己', effectKey: 'mirror-skills',
    summary: '直到你下回合，谁对你用技能，他也吃一份。',
    description: '放在自己面前直到你的下一个回合；期间任何人对你使用单体技能，同样效果也作用到施放者身上。',
    counterRules: cancelable, duration: '直到你的下一个回合开始',
  },
  // 反
  {
    name: '护身符', category: '反', scope: '自', family: '挡住', type: 'response', rarity: '普通',
    timing: '自己是技能目标时', target: '以自己为目标的技能', effectKey: 'protect-target',
    summary: '技能对你无效。',
    description: '免疫本次技能对自己的影响；不可拆分的技能整体取消。', counterRules: response,
  },
  {
    name: '甩锅', category: '反', scope: '单', family: '转移', type: 'response', rarity: '稀有',
    timing: '自己是单体技能目标时', target: '以自己为唯一目标的技能', effectKey: 'redirect-skill',
    summary: '把指向你的技能甩给另一个人。',
    description: '把以自己为唯一目标的技能转给除施放者外的任意一名玩家。', counterRules: response,
  },
  {
    name: '复读机', category: '反', scope: '自', family: '复制', type: 'active', rarity: '稀有',
    timing: '自己回合，满足被复制技能的时机', target: '上一张成功结算的技能', effectKey: 'copy-last-skill',
    summary: '复制上一张成功结算的技能，重选目标。',
    description: '复制上一张成功结算的非反制技能，重新选择目标与选项；不能复制复读机。', counterRules: cancelable,
  },
  {
    name: '以牙还牙', category: '反', scope: '单', family: '转移', type: 'response', rarity: '史诗',
    timing: '自己是单体技能目标时', target: '以自己为唯一目标的技能', effectKey: 'reflect-skill',
    summary: '把指向你的技能弹回出牌的人。',
    description: '交换施放者与目标：原施放者承受同样效果。', counterRules: response,
  },
  {
    name: '无懈可击', category: '反', scope: '单', family: '取消', type: 'response', rarity: '传说',
    timing: '任意技能结算前', target: '反制链最上层的牌', effectKey: 'cancel-skill',
    summary: '取消一张正在结算的牌。',
    description: '取消反制链最上层的牌，包括别人的反制牌。', counterRules: response,
  },
  {
    name: '王炸', category: '反', scope: '全', family: '取消', type: 'response', rarity: '传说',
    timing: '任意技能结算前', target: '反制链最上层的牌及其他三人', effectKey: 'cancel-and-redraw',
    summary: '取消一张牌，另外三人各换 1 张暗牌。',
    description: '取消反制链最上层的牌；王炸施放者之外的三人各随机弃 1 张暗手牌并补摸 1 张。', counterRules: response,
  },
  // 命
  {
    name: '背锅侠', category: '命', scope: '单', family: '改胜负', type: 'special', rarity: '稀有',
    timing: '任意时机', target: '一名其他玩家', effectKey: 'transfer-deal-in',
    summary: '本局若你点炮，算作你指定的人点炮。',
    description: '本局若你点炮，点炮转嫁给你指定的一名玩家：线下计分按他点炮算，落后补偿也给他。',
    counterRules: single, duration: '本局结束',
  },
  {
    name: '结盟契约', category: '命', scope: '单', family: '改胜负', type: 'sustained', rarity: '史诗',
    timing: '自己出牌前', target: '一名对手', effectKey: 'form-alliance',
    summary: '和一人结盟：一方胡两人都赢，一方点炮两人都输。',
    description: '与一名对手结盟：本局任一方胡牌，两人都算赢；盟友点炮时你也算输。',
    counterRules: '目标可用护身符拒绝或甩锅转移；无懈可击或王炸可取消。', duration: '本局结束',
  },
  {
    name: '天胡预言', category: '命', scope: '自', family: '加速胡牌', type: 'sustained', rarity: '神话',
    timing: '自己出牌前', target: '自己', effectKey: 'prophecy-win',
    summary: '公开宣言：3 个自己的回合内，自摸任意牌都算胡。',
    description: '公开宣言，此后 3 个自己的回合内，自摸任意牌都算胡；期间可被跳过回合拖延。',
    counterRules: cancelable, duration: '你接下来的三个回合',
  },
  // 蓄
  {
    name: '养精蓄锐', category: '蓄', scope: '自', family: '下局奖励', type: 'sustained', rarity: '稀有',
    timing: '自己出牌前', target: '自己', effectKey: 'save-for-next',
    summary: '本局不再用主动技能，下局多发 2 张。',
    description: '本局你不再使用任何主动技能（反制仍可用），下一局开局多发 2 张。', counterRules: cancelable,
    duration: '本局结束',
  },
  {
    name: '预言家', category: '蓄', scope: '单', family: '下局奖励', type: 'special', rarity: '史诗',
    timing: '任意时机', target: '你预言会胡牌的玩家', effectKey: 'predict-winner',
    summary: '预言谁先胡。猜中别人下局 +2；押自己 +3，押错 -1。',
    description: '公开预言下一个胡牌的玩家。预言别人：猜中下局多发 2 张；预言自己：猜中多发 3 张，猜错少发 1 张。',
    counterRules: cancelable, duration: '本局结束',
  },
  {
    name: '留一手', category: '蓄', scope: '自', family: '下局奖励', type: 'sustained', rarity: '史诗',
    timing: '自己出牌前', target: '自己的 1 张技能牌', effectKey: 'keep-one-card',
    summary: '本局结束时，可以留 1 张技能牌到下一局。',
    description: '本局结束时，你可以保留 1 张技能牌带入下一局；这是唯一能打破"一局一清"的牌。',
    counterRules: cancelable, duration: '本局结束',
  },
]

const definitions: SkillDefinition[] = drafts.map((draft, index) => ({
  ...draft,
  id: String(index + 1).padStart(2, '0'),
  copies: rarityCopies[draft.rarity],
}))

const byId = new Map<string, SkillDefinition>()
const effectKeys = new Set<string>()

for (const card of definitions) {
  if (!/^[a-z]+(?:-[a-z]+)*$/.test(card.effectKey) || effectKeys.has(card.effectKey)) {
    throw new Error(`Invalid or duplicate effect key for card ${card.id}: ${card.effectKey}`)
  }
  const displayFields = [card.name, card.family, card.timing, card.target, card.summary, card.description, card.counterRules]
  if (displayFields.some((value) => value.trim() === '') || card.duration?.trim() === '') {
    throw new Error(`Missing display text for card ${card.id}`)
  }
  byId.set(card.id, Object.freeze(card))
  effectKeys.add(card.effectKey)
}

if (definitions.length !== 38 || definitions.reduce((total, card) => total + card.copies, 0) !== 91) {
  throw new Error('The classic v0.2 card catalog must have 38 distinct cards and 91 card instances')
}

export const cards: readonly SkillDefinition[] = Object.freeze(definitions)

export function getCard(skillId: string): SkillDefinition | undefined {
  return byId.get(skillId)
}

export function cardIdByKey(effectKey: string): string {
  const card = definitions.find((entry) => entry.effectKey === effectKey)
  if (!card) throw new Error(`Unknown effect key: ${effectKey}`)
  return card.id
}

// 天象牌：每局开局翻一张，本局全场生效。编号与 @skill-mahjong/shared 的 omenIds 一致。
export interface OmenDefinition {
  readonly id: string
  readonly name: string
  readonly summary: string
}

export const omens: readonly OmenDefinition[] = Object.freeze([
  { id: 'blood_moon', name: '血月', summary: '本局技能不能被反制。' },
  { id: 'harvest', name: '丰年', summary: '开局每人再摸 2 张技能牌。' },
  { id: 'famine', name: '饥荒', summary: '开局每人再摸 2 张，之后本局不再摸技能牌。' },
  { id: 'storm', name: '雷暴', summary: '有人杠牌时，全员各摸 1 张技能牌。' },
  { id: 'reverse', name: '逆流', summary: '本局从一开始就逆时针打牌。' },
  { id: 'shuffle_seats', name: '换防', summary: '开局大家随机换座位再打。' },
  { id: 'mirror', name: '明镜', summary: '所有人的技能牌都要亮给大家看。' },
  { id: 'carnival', name: '狂欢', summary: '每次摸技能牌改为摸 2 张。' },
  { id: 'silence', name: '寂静', summary: '每人每回合最多打出 1 张技能牌。' },
  { id: 'rush', name: '急速', summary: '反制要在 5 秒内打出，过时不候。' },
  { id: 'mercy', name: '慈悲', summary: '点炮的人下一局开局多摸 2 张。' },
  { id: 'greed', name: '贪婪', summary: '胡牌的人下一局开局多摸 2 张。' },
].map((omen) => Object.freeze(omen)))

export function getOmen(id: string): OmenDefinition | undefined {
  return omens.find((omen) => omen.id === id)
}
