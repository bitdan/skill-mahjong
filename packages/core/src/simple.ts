import { getCard } from '@skill-mahjong/cards'
import type { GameAction, Seat } from '@skill-mahjong/shared'
import { takeCards } from './deck.ts'
import { requireRule } from './errors.ts'
import { seatName, takeRandomCard, writeLog } from './model.ts'
import type { GameContext, GameState } from './model.ts'

// 简单模式：App 只当发牌员和牌桌。摸牌、出牌、交换手牌都公开记录，
// 不跟踪回合、不开反制窗口、不做结算，规则由大家线下判断。

const cardName = (skillId: string) => getCard(skillId)?.name ?? skillId

function takeFromHand(game: GameState, seat: Seat, cardInstanceId: string) {
  const hand = game.hands[seat]!
  const index = hand.findIndex((card) => card.instanceId === cardInstanceId)
  requireRule(index >= 0, 'CARD_NOT_HELD', '这张技能牌不在你的手牌中')
  return hand.splice(index, 1)[0]!
}

export function applySimpleAction(game: GameState, actor: Seat, action: GameAction, ctx: GameContext) {
  switch (action.type) {
    case 'draw': {
      const { state, drawn } = takeCards(game, actor, 1)
      requireRule(drawn.length > 0, 'NO_CARDS', '技能牌堆已经抽完')
      Object.assign(game, state)
      writeLog(game, ctx, `${seatName(actor)}摸了一张技能牌。`)
      return
    }
    case 'show': {
      const card = takeFromHand(game, actor, action.cardInstanceId)
      game.discardPile.push(card)
      const target = action.target ?? null
      game.lastShown = { id: ctx.id(), skillId: card.skillId, seat: actor, target }
      const aim = target === null || target === actor ? '' : `，目标${seatName(target)}`
      writeLog(game, ctx, `${seatName(actor)}打出「${cardName(card.skillId)}」${aim}。`)
      return
    }
    case 'place': {
      const card = takeFromHand(game, actor, action.cardInstanceId)
      game.placed.push({ id: ctx.id(), card, seat: action.seat, by: actor })
      const where = action.seat === actor ? '自己面前' : `${seatName(action.seat)}面前`
      writeLog(game, ctx, `${seatName(actor)}把「${cardName(card.skillId)}」摆在${where}。`)
      return
    }
    case 'unplace': {
      const index = game.placed.findIndex((entry) => entry.id === action.placedId)
      requireRule(index >= 0, 'NOT_PLACED', '这张牌已经被收走了')
      const [entry] = game.placed.splice(index, 1)
      game.discardPile.push(entry!.card)
      writeLog(game, ctx, `${seatName(actor)}收走了${seatName(entry!.seat)}面前的「${cardName(entry!.card.skillId)}」。`)
      return
    }
    case 'give': {
      requireRule(action.seat !== actor, 'INVALID_TARGET', '请选择另一位玩家')
      const card = takeFromHand(game, actor, action.cardInstanceId)
      game.hands[action.seat]!.push(card)
      writeLog(game, ctx, `${seatName(actor)}交给${seatName(action.seat)}一张技能牌。`)
      return
    }
    case 'take': {
      requireRule(action.seat !== actor, 'INVALID_TARGET', '请选择另一位玩家')
      const card = takeRandomCard(game, action.seat, ctx.random)
      requireRule(card, 'NO_CARDS', `${seatName(action.seat)}手里没有技能牌`)
      game.hands[actor]!.push(card)
      writeLog(game, ctx, `${seatName(actor)}从${seatName(action.seat)}手里随机抽走一张技能牌。`)
      return
    }
    case 'discard': {
      const card = takeFromHand(game, actor, action.cardInstanceId)
      game.discardPile.push(card)
      writeLog(game, ctx, `${seatName(actor)}弃掉了一张技能牌。`)
      return
    }
    default:
      requireRule(false, 'WRONG_MODE', '简单模式下没有这个操作')
  }
}
