import { getCard } from '@skill-mahjong/cards'
import { seats } from '@skill-mahjong/shared'
import type { Seat } from '@skill-mahjong/shared'
import { keyOf, seatName, stepSeat, takeRandomCard, writeLog } from './model.ts'
import type { DeclaredSkill, EffectTrigger, GameContext, GameState, StoredEffect } from './model.ts'

export function skillName(skill: DeclaredSkill) {
  const played = getCard(skill.effectiveSkillId)!.name
  return skill.card.skillId !== skill.effectiveSkillId ? `复读机（${played}）` : played
}

// 每张技能在线下要做的事，以及持续效果在牌桌上显示的说明。
export function instruction(skill: DeclaredSkill): string {
  const who = seatName(skill.actor)
  const targets = skill.targets.map(seatName).join('、')
  const { tile, suit, amount } = skill.options
  switch (keyOf(skill.effectiveSkillId)) {
    case 'peek-concealed-tiles': return `${who}私下随机查看${targets}的 2 张暗手牌。`
    case 'choose-wall-draw': return `${who}查看牌墙顶部 3 张，选 1 张作为这次摸牌，另外 2 张按原顺序放回。`
    case 'reveal-concealed-hand': return `${targets}公开全部暗手牌，直到下次出牌完成。`
    case 'reveal-ready-hand': return `${targets}当众如实告诉${who}：是否听牌，以及听哪几张。`
    case 'expose-opponent-tiles': return `${targets}各随机公开 2 张暗手牌，直到${who}下回合开始。`
    case 'replace-concealed-tiles': return `${who}选 ${amount} 张暗手牌放到牌墙底，再从牌墙顶摸同样数量。`
    case 'take-random-tile': return `${who}随机取走${targets}的 1 张暗手牌，再选自己 1 张交给${targets}。`
    case 'make-wildcard': return `${who}在线下指定自己 1 张牌作万能牌。这张牌被打出或换走时，在手机上报告效果结束。`
    case 'retrieve-discard': return `${who}从牌河取回 1 张未被碰杠的弃牌，再将自己 1 张牌移入废牌区。`
    case 'pass-random-tile': return '每人随机抽 1 张自己的暗手牌，同时交给下家。'
    case 'exchange-concealed-hands': return `${who}与${targets}核对暗手牌数量相同后，交换全部暗手牌，人不动。`
    case 'rotate-concealed-hands': return '全员把整手暗手牌传给下家；张数不同时，各随机传递四人暗手牌数的最小值。'
    case 'make-two-wildcards': return `${who}任选 2 张暗手牌视为万能牌，持续到本局结束，仍需正常胡牌。`
    case 'silence-player': return `${targets}直到其下一个回合结束前不能使用技能，包括反制。`
    case 'choose-blind-discard': return `${targets}下次出牌时，由${who}盲选其 1 张暗手牌打出。`
    case 'skip-next-turn': return `${targets}跳过下一次正常摸牌和出牌，仍可碰杠胡。`
    case 'taunt-player': return `${targets}下一个需要指定目标的技能只能以${who}为目标。`
    case 'seal-suit': return `接下来一圈内，全场不能打出${suit}子。`
    case 'swap-seats': return `${who}与${targets}起身交换座位，各自带上自己的手牌和面前的牌。`
    case 'reverse-turn-order': return '出牌顺序反转，持续到本局结束或再次反转。'
    case 'silence-opponents': return `${targets}在${who}下次回合开始前不能使用技能，包括反制。`
    case 'take-extra-turn': return `本回合结束后，其他人全部跳过，${who}立刻再走一回合。`
    case 'drain-on-claim': return `本局谁碰或杠${who}打出的牌，${who}就从他手里随机抽 1 张技能牌。`
    case 'curse-tile': return `接下来一圈内谁打出「${tile}」，${who}就从他手里随机抽 1 张技能牌。`
    case 'time-bomb': return `定时炸弹放在${targets}面前，每回合结束传给下家；三圈后在谁面前，谁跳过一回合并随机弃 1 张技能牌。`
    case 'mirror-skills': return `直到${who}下回合开始，任何人对${who}使用单体技能，施放者也承受同样效果。`
    case 'transfer-deal-in': return `本局若${who}点炮，算作${targets}点炮。`
    case 'form-alliance': return `${who}与${targets}结盟：本局任一方胡牌两人都算赢，一方点炮两人都算输。`
    case 'prophecy-win': return `${who}公开宣言天胡：接下来 3 个自己的回合内，自摸任意牌都算胡。`
    case 'save-for-next': return `${who}本局不再使用主动技能（反制仍可用），下一局开局多发 2 张。`
    case 'predict-winner': return `${who}预言下一个胡牌的是${targets}。`
    case 'keep-one-card': return `本局结束时，${who}可以保留 1 张技能牌带入下一局。`
    case 'cancel-and-redraw': return `王炸余波：${targets}各随机弃 1 张暗手牌到废牌区，再各补摸 1 张。`
    default: throw new Error(`No physical instruction for skill ${skill.effectiveSkillId}`)
  }
}

function addEffect(
  game: GameState, skill: DeclaredSkill, ctx: GameContext, trigger: EffectTrigger,
  extra: Partial<StoredEffect> = {},
) {
  game.effects.push({
    id: ctx.id(), skillId: skill.effectiveSkillId, source: skill.actor, targets: [...skill.targets],
    trigger, description: instruction(skill), createdTurn: game.turn, ...extra,
  })
}

function replaceEffect(game: GameState, effectKey: string, keep: (effect: StoredEffect) => boolean) {
  game.effects = game.effects.filter((effect) => keyOf(effect.skillId) !== effectKey || keep(effect))
}

export function clearWildEffect(game: GameState, seat: Seat, effectId?: string) {
  const before = game.effects.length
  game.effects = game.effects.filter((effect) =>
    effect.trigger !== 'wild' || effect.source !== seat || (effectId !== undefined && effect.id !== effectId))
  return game.effects.length < before
}

export function stealSkillCard(game: GameState, from: Seat, to: Seat, ctx: GameContext, reason: string) {
  if (from === to) return
  const card = takeRandomCard(game, from, ctx.random)
  if (!card) {
    writeLog(game, ctx, `${reason}：${seatName(from)}没有技能牌可抽。`)
    return
  }
  game.hands[to]!.push(card)
  writeLog(game, ctx, `${reason}：${seatName(to)}从${seatName(from)}手里抽走 1 张技能牌。`)
}

// 技能确认结算后，把它对牌桌状态的影响记下来。
export function recordEffect(game: GameState, skill: DeclaredSkill, ctx: GameContext) {
  const [target] = skill.targets
  switch (keyOf(skill.effectiveSkillId)) {
    case 'choose-wall-draw':
      game.phase = 'after_draw'
      game.drewTile = true
      break
    case 'reveal-concealed-hand':
    case 'choose-blind-discard':
      replaceEffect(game, keyOf(skill.effectiveSkillId), (effect) => !effect.targets.includes(target!))
      addEffect(game, skill, ctx, 'target_discard')
      break
    case 'expose-opponent-tiles':
    case 'silence-opponents':
    case 'mirror-skills':
      addEffect(game, skill, ctx, 'source_start')
      break
    case 'exchange-concealed-hands':
      for (const seat of [skill.actor, ...skill.targets]) clearWildEffect(game, seat)
      break
    case 'make-wildcard':
      addEffect(game, skill, ctx, 'wild')
      break
    case 'make-two-wildcards':
      addEffect(game, skill, ctx, 'game_end')
      break
    case 'silence-player':
      addEffect(game, skill, ctx, 'target_end')
      break
    case 'skip-next-turn':
      addEffect(game, skill, ctx, 'skip', { remaining: 1 })
      break
    case 'taunt-player':
      replaceEffect(game, 'taunt-player', (effect) => !effect.targets.includes(target!))
      addEffect(game, skill, ctx, 'taunt')
      break
    case 'seal-suit':
      addEffect(game, skill, ctx, 'turns', { remaining: 4, suit: skill.options.suit })
      break
    case 'curse-tile':
      addEffect(game, skill, ctx, 'turns', { remaining: 4, tile: skill.options.tile })
      break
    case 'swap-seats': {
      const from = game.order.indexOf(skill.actor)
      const to = game.order.indexOf(target!)
      game.order[from] = target!
      game.order[to] = skill.actor
      break
    }
    case 'reverse-turn-order':
      game.direction = game.direction === 1 ? -1 : 1
      replaceEffect(game, 'reverse-turn-order', () => false)
      if (game.direction === -1) addEffect(game, skill, ctx, 'game_end')
      break
    case 'take-extra-turn':
      game.extraTurn = skill.actor
      break
    case 'drain-on-claim':
    case 'transfer-deal-in':
    case 'form-alliance':
    case 'save-for-next':
      addEffect(game, skill, ctx, 'game_end')
      break
    case 'predict-winner':
      replaceEffect(game, 'predict-winner', (effect) => effect.source !== skill.actor)
      addEffect(game, skill, ctx, 'game_end')
      break
    case 'keep-one-card':
      if (!game.effects.some((effect) => keyOf(effect.skillId) === 'keep-one-card' && effect.source === skill.actor)) {
        addEffect(game, skill, ctx, 'game_end')
      }
      break
    case 'time-bomb':
      addEffect(game, skill, ctx, 'bomb', { remaining: 12 })
      break
    case 'prophecy-win':
      replaceEffect(game, 'prophecy-win', (effect) => effect.source !== skill.actor)
      addEffect(game, skill, ctx, 'prophecy', { remaining: 3 })
      break
  }
}

export function tickDiscardEffects(game: GameState) {
  game.effects = game.effects.filter((effect) =>
    effect.trigger !== 'target_discard' || !effect.targets.includes(game.currentSeat))
}

// 一个回合结束时：倒计时、传炸弹、结束"直到目标回合结束"的效果。
export function tickEndEffects(game: GameState, ctx: GameContext) {
  const ended = game.currentSeat
  const survivors: StoredEffect[] = []
  for (const effect of game.effects) {
    switch (effect.trigger) {
      case 'target_end':
        if (effect.createdTurn !== game.turn && effect.targets.includes(ended)) continue
        break
      case 'turns':
        effect.remaining = effect.remaining! - 1
        if (effect.remaining <= 0) continue
        break
      case 'prophecy':
        if (effect.source === ended) {
          effect.remaining = effect.remaining! - 1
          if (effect.remaining <= 0) {
            writeLog(game, ctx, `${seatName(ended)}的天胡预言没有应验。`)
            continue
          }
        }
        break
      case 'bomb': {
        effect.remaining = effect.remaining! - 1
        const holder = effect.targets[0]!
        if (effect.remaining <= 0) {
          survivors.push(explodeBomb(game, holder, effect, ctx))
          continue
        }
        effect.targets = [stepSeat(game, holder, game.direction)]
        effect.description = `定时炸弹在${seatName(effect.targets[0]!)}面前，还剩 ${effect.remaining} 个回合。`
        break
      }
    }
    survivors.push(effect)
  }
  game.effects = survivors
}

function explodeBomb(game: GameState, holder: Seat, bomb: StoredEffect, ctx: GameContext): StoredEffect {
  const card = takeRandomCard(game, holder, ctx.random)
  if (card) game.discardPile.push(card)
  writeLog(game, ctx, `定时炸弹在${seatName(holder)}面前爆炸：跳过一回合${card ? '，并随机弃掉 1 张技能牌' : ''}。`)
  return {
    id: ctx.id(), skillId: bomb.skillId, source: bomb.source, targets: [holder], trigger: 'skip',
    remaining: 1, createdTurn: game.turn, description: `${seatName(holder)}被炸弹炸中，跳过下一次正常回合。`,
  }
}

export function tickStartEffects(game: GameState, seat: Seat) {
  game.effects = game.effects.filter((effect) => effect.trigger !== 'source_start' || effect.source !== seat)
}

export function tickSkipEffects(game: GameState, seat: Seat) {
  let skipped = false
  const survivors: StoredEffect[] = []
  for (const effect of game.effects) {
    if (!skipped && effect.trigger === 'skip' && effect.targets.includes(seat)) {
      skipped = true
      effect.remaining = effect.remaining! - 1
      if (effect.remaining <= 0) continue
    }
    survivors.push(effect)
  }
  game.effects = survivors
  return skipped
}

export function confirmationSeats(skill: DeclaredSkill): Seat[] {
  const key = keyOf(skill.effectiveSkillId)
  if (['pass-random-tile', 'rotate-concealed-hands'].includes(key)) return [...seats]
  return [...new Set([skill.actor, ...skill.targets])]
}
