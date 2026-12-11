import { getCard } from '@skill-mahjong/cards'
import { seats } from '@skill-mahjong/shared'
import type { Seat } from '@skill-mahjong/shared'
import { seatName } from './model.ts'
import type { DeclaredSkill, GameContext, GameState, StoredEffect } from './model.ts'

export function skillName(skill: DeclaredSkill) {
  const played = getCard(skill.effectiveSkillId)!.name
  return skill.card.skillId === '32' ? `复读机（${played}）` : played
}

export function instruction(game: GameState, skill: DeclaredSkill): string {
  const who = seatName(skill.actor)
  const targets = skill.targets.map(seatName).join('、')
  const { tile, choice, amount } = skill.options
  switch (skill.effectiveSkillId) {
    case '01': return `${who}私下随机查看${targets}的 2 张暗手牌。`
    case '02': return `${who}查看牌墙顶部 3 张并选 1 张作为这次摸牌，另外 2 张按原顺序放回。`
    case '03': return `${who}私下查看${targets}全部暗手牌。查看权持续到目标下次出牌。`
    case '04': return `${who}查看牌墙顶部 5 张，按任意顺序放回，然后正常摸牌。`
    case '05': return `${who}私下查看${targets}即将摸到的牌，保持牌墙原样，让${targets}正常摸牌。`
    case '06': return `${targets}私下如实告诉${who}是否听牌，以及所有听牌。`
    case '07': return `${targets}各自报出暗手中「${tile}」的数量。`
    case '08': return `${targets}各随机公开 2 张暗手牌，直到${who}下回合开始。`
    case '09': return `${who}随机取走${targets}的 1 张暗手牌，再选自己的 1 张牌交给${targets}。双方牌数保持不变。`
    case '10': return `${who}选 2 张暗手牌移入独立废牌区，再摸 2 张。`
    case '11': return `${who}与${targets}核对暗手牌数量相同后，交换全部暗手牌。`
    case '12': return `${who}在线下指定自己手中 1 张牌作万能牌。这张牌被打出或换走时，在手机上报告效果结束。`
    case '13': return `${targets}各随机选择 1 张暗手牌，与对方交换。`
    case '14': return `${who}从牌河取 1 张仍可取的弃牌，再将自己 1 张牌移入废牌区。`
    case '15': return `${targets}选自己的 1 张牌交给${who}，${who}再选自己的 1 张牌交给${targets}。`
    case '16': return `${who}选 ${amount} 张暗手牌放到牌墙底，再从顶部摸同样数量。`
    case '17': return `${targets}直到其下一个回合结束前无法使用技能，包括反制。`
    case '18': return `${targets}跳过下一次正常摸牌和出牌，仍可吃碰杠胡。`
    case '19': return `确认反转轮转和吃牌方向。此局将按${game.direction === 1 ? '反向' : '原方向'}轮转。`
    case '20': return `${targets}下次出牌时，由${who}盲选其 1 张暗手牌打出。`
    case '21': return `${targets}在${who}下次回合开始前无法使用技能，包括反制。`
    case '22': return `${targets}公开全部暗手牌，直到下次出牌完成。`
    case '23': return '接下来全场正常打出的 2 张牌不能吃碰杠，仍允许胡。'
    case '24': return `${targets}下次出牌时，若持有「${tile}」，必须打出该牌。`
    case '33': return '全员沿物理顺时针方向传递全部暗手牌；手牌数不同时，各随机传递与全场最少暗手牌数相同的张数。'
    case '34': return `${targets}各随机弃 2 张暗手牌至废牌区，再各补摸 2 张。`
    case '35': return '每位玩家随机抽 1 张自己的暗手牌，同时交给物理左手边的玩家。'
    case '36': return `在桌面上退回${seatName(game.replaySeat!)}上一回合摸到的牌，收回当时打出的牌，再重做该回合。已看到的信息和已消耗的技能牌保留。`
    case '37': return `${targets}各随机弃 1 张暗手牌到废牌区，再各补摸 1 张。`
    case '39': return `${targets}各随机给${who} 1 张暗手牌，${who}再选 ${skill.targets.length} 张分别归还，每位目标一张。`
    case '40':
      if (choice === 'wild_win') return `${who}的全部暗手牌暂时视为万能牌，请在线下立即确认是否能胡。`
      if (choice === 'banish') return `${targets}跳过接下来的两次正常摸打回合，仍可吃碰杠胡。`
      return `${who}保留本次摸到的牌，与${targets}确认余下暗手牌数量相同后交换余牌。`
    default: throw new Error(`No physical instruction for skill ${skill.effectiveSkillId}`)
  }
}

function newEffect(
  game: GameState,
  skill: DeclaredSkill,
  ctx: GameContext,
  trigger: StoredEffect['trigger'],
  description: string,
  remaining?: number,
) {
  game.effects.push({
    id: ctx.id(), skillId: skill.effectiveSkillId, source: skill.actor, targets: skill.targets,
    trigger, description, createdTurn: game.turn, remaining,
  })
}

export function clearWildEffect(game: GameState, seat: Seat, effectId?: string) {
  const oldCount = game.effects.length
  game.effects = game.effects.filter((effect) =>
    effect.trigger !== 'wild' || effect.source !== seat || (effectId !== undefined && effect.id !== effectId))
  return game.effects.length < oldCount
}

export function recordEffect(game: GameState, skill: DeclaredSkill, ctx: GameContext) {
  const description = instruction(game, skill)
  switch (skill.effectiveSkillId) {
    case '02':
    case '04':
      game.phase = 'after_draw'
      game.drewTile = true
      game.replaySeat = null
      break
    case '03':
    case '22':
      newEffect(game, skill, ctx, 'target_discard', description)
      break
    case '08':
    case '21':
      newEffect(game, skill, ctx, 'source_start', description)
      break
    case '11':
      for (const seat of [skill.actor, ...skill.targets]) clearWildEffect(game, seat)
      break
    case '12':
      newEffect(game, skill, ctx, 'wild', description)
      break
    case '17':
      newEffect(game, skill, ctx, 'target_end', description)
      break
    case '18':
      newEffect(game, skill, ctx, 'skip', description, 1)
      break
    case '19':
      game.direction = game.direction === 1 ? -1 : 1
      game.effects = game.effects.filter((effect) => effect.skillId !== '19')
      if (game.direction === -1) newEffect(game, skill, ctx, 'game_end', description)
      break
    case '20':
    case '24':
      game.effects = game.effects.filter((effect) =>
        !(['20', '24'].includes(effect.skillId) && effect.targets.some((seat) => skill.targets.includes(seat))))
      newEffect(game, skill, ctx, 'target_discard', description)
      break
    case '23':
      newEffect(game, skill, ctx, 'global_discard', description, 2)
      break
    case '36':
      game.currentSeat = game.replaySeat!
      game.replaySeat = null
      game.claimedTurn = false
      game.drewTile = false
      game.activeUsed = 0
      game.offTurnUsed = []
      game.completedTurns--
      break
    case '40':
      if (skill.options.choice === 'banish') newEffect(game, skill, ctx, 'skip', description, 2)
      if (skill.options.choice === 'exchange') {
        for (const seat of skill.targets) clearWildEffect(game, seat)
      }
      break
  }
}

export function tickDiscardEffects(game: GameState) {
  game.effects = game.effects.filter((effect) => {
    if (effect.trigger === 'target_discard') return !effect.targets.includes(game.currentSeat)
    if (effect.trigger === 'global_discard') {
      effect.remaining = effect.remaining! - 1
      return effect.remaining > 0
    }
    return true
  })
}

export function tickEndEffects(game: GameState) {
  game.effects = game.effects.filter((effect) =>
    effect.trigger !== 'target_end' || effect.createdTurn === game.turn || !effect.targets.includes(game.currentSeat))
}

export function tickStartEffects(game: GameState, seat: Seat) {
  game.effects = game.effects.filter((effect) => effect.trigger !== 'source_start' || effect.source !== seat)
}

export function tickSkipEffects(game: GameState, seat: Seat) {
  let skipped = false
  game.effects = game.effects.filter((effect) => {
    if (effect.trigger !== 'skip' || !effect.targets.includes(seat)) return true
    skipped = true
    effect.remaining = effect.remaining! - 1
    return effect.remaining > 0
  })
  return skipped
}

export function confirmationSeats(skill: DeclaredSkill): Seat[] {
  if (skill.effectiveSkillId === '36') return [...seats]
  return [...new Set([skill.actor, ...skill.targets])]
}
