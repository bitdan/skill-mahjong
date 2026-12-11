<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { getCard, getOmen } from '@skill-mahjong/cards'
import { policyFor } from '@skill-mahjong/core'
import { seats, type ActiveEffect, type GameView, type PlayOptions, type RoomSnapshot, type Seat } from '@skill-mahjong/shared'
import { playerName } from '../lib/seats'
import { useRoomStore } from '../stores/room'
import CounterPanel from './CounterPanel.vue'
import ModalDialog from './ModalDialog.vue'
import PlayChoices from './PlayChoices.vue'
import SkillCard from './SkillCard.vue'
import SkillInfo from './SkillInfo.vue'

const props = defineProps<{ snapshot: RoomSnapshot, game: GameView }>()
const room = useRoomStore()
const selection = ref<string>()
const playOptions = ref<PlayOptions | null>(null)
const hostDialog = ref<'advance' | 'kong' | 'round' | 'end'>()
const nextSeat = ref<Seat | ''>('')
const claimed = ref(true)
const kongSeat = ref<Seat>(props.game.currentSeat)
const kongOrdinal = ref(1)
const winner = ref<Seat | ''>('')
const dealtIn = ref<Seat | ''>('')
const clearWild = ref(false)
const curseVictim = ref<Record<string, Seat | ''>>({})
const self = computed(() => props.snapshot.selfSeat)
const name = (seat: Seat) => playerName(props.snapshot, seat)
const selected = computed(() => props.game.hand.find((entry) => entry.instanceId === selection.value))
const card = computed(() => selected.value ? getCard(selected.value.skillId) : undefined)
const effective = computed(() => {
  if (card.value?.effectKey !== 'copy-last-skill') return card.value
  const previous = props.game.lastSkillId ? getCard(props.game.lastSkillId) : undefined
  return previous && previous.type !== 'response' && previous.effectKey !== 'copy-last-skill' ? previous : undefined
})
const omen = computed(() => props.game.omen ? getOmen(props.game.omen) : undefined)
const host = computed(() => self.value === props.snapshot.hostSeat)
const playing = computed(() => props.game.status === 'playing')
const overLimit = computed(() => props.game.mustDiscard)
const hasCards = computed(() => props.game.deckCount > 0)
const keyOf = (effect: ActiveEffect) => getCard(effect.skillId)?.effectKey
const wildcards = computed(() => props.game.effects.filter((effect) => keyOf(effect) === 'make-wildcard' && effect.source === self.value))
const keepEffect = computed(() => props.game.effects.find((effect) => keyOf(effect) === 'keep-one-card' && effect.source === self.value))
const mayConfirm = computed(() => props.game.confirmation?.remainingSeats.includes(self.value))
const myTurn = computed(() => props.game.currentSeat === self.value)
// 轮到的玩家自己推进，房主可以代点
const canAdvance = computed(() => playing.value && (myTurn.value || host.value))
const playHint = computed(() => {
  if (!effective.value || !playing.value) return ''
  const game = props.game
  const myTurn = game.currentSeat === self.value
  const timing = policyFor(effective.value.id).timing ?? 'after_draw'
  const silenced = game.effects.some((effect) =>
    ['silence-player', 'silence-opponents'].includes(keyOf(effect) ?? '') && effect.targets.includes(self.value))
  if (silenced) return '你当前被禁止使用技能。'
  if (card.value?.effectKey === 'copy-last-skill' && !myTurn) return '复读机只能在自己的回合使用。'
  if (timing === 'anytime') return ''
  if (game.effects.some((effect) => keyOf(effect) === 'save-for-next' && effect.source === self.value)) return '养精蓄锐期间不能再使用主动技能。'
  if (myTurn && game.activeLimit > 0 && game.activeUsed >= game.activeLimit) return '本回合主动技能次数已用完。'
  return myTurn ? '' : '请在自己的回合使用。'
})
const hand = computed(() => props.game.hand.flatMap((instance) => {
  const info = getCard(instance.skillId)
  return info ? [{ instance, info }] : []
}))
const logs = computed(() => [...props.game.logs].reverse())
const result = computed(() => props.game.result)
const resultLines = computed(() => {
  const outcome = result.value
  if (!outcome) return []
  const lines: string[] = []
  if (outcome.dealtIn !== null) lines.push(`${name(outcome.dealtIn)}点炮`)
  if (outcome.coWinners.length) lines.push(`盟友${outcome.coWinners.map(name).join('、')}同算赢`)
  if (outcome.coLosers.length) lines.push(`${outcome.coLosers.map(name).join('、')}连带算输`)
  return lines
})
const nextHand = computed(() => seats.flatMap((seat) => {
  const outcome = result.value
  if (!outcome) return []
  const bonus = outcome.nextBonus[seat] ?? 0
  const kept = outcome.kept[seat]
  if (!bonus && !kept) return []
  const parts = [bonus ? `${bonus > 0 ? '多' : '少'}发 ${Math.abs(bonus)} 张` : '', kept ? `留下「${getCard(kept)?.name}」` : '']
  return [{ seat, text: parts.filter(Boolean).join('，') }]
}))
const hostTitles = { advance: '碰杠或调整下一位', kong: '登记杠牌奖励', round: '确认完成一圈', end: '结束本局' }
const confirmationTitles = { recheck: '核对线下条件', win: '确认胡牌', effect: '线下执行', dispute: '处理线下争议' }

watch(() => props.game.status, (status) => {
  if (status !== 'playing') {
    selection.value = undefined
    hostDialog.value = undefined
  }
})
watch(() => props.game.confirmation?.id, () => { clearWild.value = false })

function remainingLabel(effect: ActiveEffect) {
  if (effect.remaining === undefined) return ''
  switch (keyOf(effect)) {
    case 'skip-next-turn': return `还需跳过 ${effect.remaining} 次正常回合`
    case 'prophecy-win': return `还剩 ${effect.remaining} 个自己的回合`
    default: return `还剩 ${effect.remaining} 个回合`
  }
}

function showCard(instanceId: string) {
  selection.value = instanceId
  playOptions.value = null
  room.error = ''
}

async function discard() {
  if (selected.value && await room.send({ type: 'discard', cardInstanceId: selected.value.instanceId })) selection.value = undefined
}

async function play() {
  if (selected.value && playOptions.value && await room.send({ type: 'play', cardInstanceId: selected.value.instanceId, options: playOptions.value })) selection.value = undefined
}

async function keep() {
  if (selected.value) await room.send({ type: 'keepCard', cardInstanceId: selected.value.instanceId })
}

async function reportCurse(effect: ActiveEffect) {
  const victim = curseVictim.value[effect.id]
  if (victim === undefined || victim === '') return
  if (await room.send({ type: 'triggerCurse', effectId: effect.id, seat: victim })) curseVictim.value[effect.id] = ''
}

function openHostDialog(dialog: NonNullable<typeof hostDialog.value>) {
  room.error = ''
  hostDialog.value = dialog
  nextSeat.value = ''
  claimed.value = true
  kongSeat.value = props.game.currentSeat
  kongOrdinal.value = 1
  winner.value = ''
  dealtIn.value = ''
}

async function advance() {
  await room.send({ type: 'advance' })
}

async function submitHostDialog() {
  switch (hostDialog.value) {
    case 'advance':
      if (nextSeat.value === '') return
      if (await room.send({
        type: 'advance', nextSeat: nextSeat.value, ...(claimed.value ? { claimed: true } : {}),
      })) hostDialog.value = undefined
      break
    case 'kong':
      if (await room.send({ type: 'awardKong', seat: kongSeat.value, ordinal: kongOrdinal.value })) hostDialog.value = undefined
      break
    case 'round':
      if (await room.send({ type: 'completeRound' })) hostDialog.value = undefined
      break
    case 'end':
      if (await room.send({
        type: 'end',
        ...(winner.value === '' ? {} : { winner: winner.value }),
        ...(dealtIn.value === '' ? {} : { dealtIn: dealtIn.value }),
      })) hostDialog.value = undefined
      break
  }
}

async function object() {
  if (props.game.confirmation) await room.send({ type: 'confirm', confirmationId: props.game.confirmation.id, approved: false })
}

async function confirm(approved?: boolean) {
  if (!props.game.confirmation || !mayConfirm.value) return
  await room.send({ type: 'confirm', confirmationId: props.game.confirmation.id, ...(approved === undefined ? {} : { approved }), ...(clearWild.value ? { clearWild: true } : {}) })
}
</script>

<template>
  <div class="flow">
    <section v-if="game.status === 'finished'" class="draw-table result-table" aria-labelledby="result-title">
      <span class="result-mark" aria-hidden="true">{{ game.winner === null ? '和' : '胡' }}</span>
      <div class="draw-copy">
        <h2 id="result-title">{{ game.winner === null ? '本局流局' : `${name(game.winner)}胡牌` }}</h2>
        <p v-if="resultLines.length">{{ resultLines.join('，') }}。</p>
        <ul v-if="nextHand.length" class="next-hand" aria-label="下一局">
          <li v-for="entry in nextHand" :key="entry.seat"><strong>{{ name(entry.seat) }}</strong>{{ entry.text }}</li>
        </ul>
        <button v-if="host" type="button" class="button button-gold" :disabled="!room.canSend" @click="room.send({ type: 'restart' })">再开一局</button>
        <p v-else>等待房主开启下一局。</p>
      </div>
    </section>
    <template v-else>
      <section class="panel turn-banner" aria-label="回合状态">
        <div><span>第 {{ game.turn }} 回合 · 已完成 {{ game.rounds }} 圈</span><h2>{{ game.currentSeat === self ? '轮到你了' : `轮到${name(game.currentSeat)}` }}</h2></div>
        <div class="turn-direction"><strong>{{ game.direction === 1 ? '正常轮转' : '反向轮转' }}</strong></div>
        <div v-if="canAdvance" class="turn-actions">
          <button type="button" class="button button-gold" :disabled="!room.canSend" @click="advance">{{ myTurn ? '打完了，下一位' : `代${name(game.currentSeat)}推进` }}</button>
          <button type="button" class="button button-secondary" :disabled="!room.canSend" @click="openHostDialog('advance')">被碰/杠</button>
        </div>
      </section>
      <section v-if="omen" class="omen-strip" aria-label="本局天象">
        <span class="omen-seal" aria-hidden="true">{{ omen.name.slice(0, 1) }}</span>
        <div><strong>天象 · {{ omen.name }}</strong><span>{{ omen.summary }}</span></div>
      </section>
      <div class="stat-row">
        <div><span>牌堆</span><strong>{{ game.deckCount }}</strong></div>
        <div><span>弃牌</span><strong>{{ game.discardCount }}</strong></div>
        <div><span>手牌</span><strong>{{ game.hand.length }}/{{ game.handLimit }}</strong></div>
      </div>
      <CounterPanel v-if="game.pending" :key="game.pending.id" :snapshot="snapshot" :game="game" :pending="game.pending" />
      <section v-if="game.confirmation" class="panel reaction-panel flow" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{{ confirmationTitles[game.confirmation.kind] }}</h2>
        <p>{{ game.confirmation.instruction }}</p>
        <p v-if="game.confirmation.remainingSeats.length" class="muted">等待确认：{{ game.confirmation.remainingSeats.map(name).join('、') }}</p>
        <label v-if="wildcards.length && mayConfirm && game.confirmation.kind === 'effect'" class="check-field"><input v-model="clearWild" type="checkbox" />本次操作中，我的{{ wildcards.length > 1 ? '所有' : '' }}万能牌已被交换或打出。</label>
        <div v-if="mayConfirm" class="actions">
          <button type="button" class="button button-primary" :disabled="!room.canSend" @click="confirm(game.confirmation.kind === 'effect' ? undefined : true)">{{ game.confirmation.kind === 'effect' ? '已执行' : '条件满足' }}</button>
          <button type="button" class="button button-secondary" :disabled="!room.canSend" @click="confirm(false)">条件不足，取消</button>
        </div>
        <div v-else-if="game.confirmation.kind !== 'dispute'" class="actions">
          <button type="button" class="button button-secondary" :disabled="!room.canSend" @click="object">有问题</button>
        </div>
        <template v-if="game.confirmation.kind === 'dispute'">
          <button v-if="host" type="button" class="button button-primary" :disabled="!room.canSend" @click="room.send({ type: 'resolveDispute', confirmationId: game.confirmation.id })">记录争议并继续</button>
          <p v-else class="muted">等待房主与全桌玩家确认。</p>
        </template>
      </section>
      <section class="flow" aria-labelledby="hand-title">
        <div class="section-heading">
          <h2 id="hand-title">我的技能牌</h2>
          <button v-if="game.drawCredits > 0" class="button button-primary" type="button" :disabled="!room.canSend || !playing || overLimit || !hasCards" @click="room.send({ type: 'draw' })">领取补牌（{{ game.drawCredits }}）</button>
        </div>
        <p v-if="overLimit" class="notice warning" role="status">手牌已满，打开一张手牌弃掉后再行动。</p>
        <p v-else-if="!hasCards && game.drawCredits > 0" class="notice" role="status">本局的技能牌堆已经抽完，补牌机会作废。</p>
        <p v-if="keepEffect" class="notice" role="status">留一手：{{ keepEffect.keepCardId ? '已选好要留到下一局的牌，可以随时改。' : '打开一张手牌，选它留到下一局；不选则保留第一张。' }}</p>
        <p v-if="!hand.length" class="muted">手中没有技能牌。</p>
        <div class="hand-grid">
          <SkillCard v-for="{ instance, info } in hand" :key="instance.instanceId" :card="info" :class="{ 'card-kept': instance.instanceId === keepEffect?.keepCardId }" @select="showCard(instance.instanceId)" />
        </div>
      </section>
      <section v-if="game.effects.length" class="panel flow" aria-labelledby="effect-title">
        <h2 id="effect-title">桌上的持续效果</h2>
        <ul class="record-list">
          <li v-for="effect in game.effects" :key="effect.id">
            <strong>{{ getCard(effect.skillId)?.name ?? effect.skillId }}<template v-if="effect.targets.length"> · {{ effect.targets.map(name).join('、') }}</template></strong>
            <span>{{ effect.description }}</span>
            <span v-if="effect.remaining !== undefined" class="muted">{{ remainingLabel(effect) }}</span>
            <button v-if="keyOf(effect) === 'make-wildcard' && effect.source === self" type="button" class="button button-secondary" :disabled="!room.canSend || game.status === 'countering'" @click="room.send({ type: 'expireWild', effectId: effect.id })">报告此万能牌已打出或交换</button>
            <form v-if="keyOf(effect) === 'curse-tile'" class="inline-form" @submit.prevent="reportCurse(effect)">
              <select v-model="curseVictim[effect.id]" aria-label="打出被诅咒牌的玩家">
                <option value="">谁打出了「{{ effect.tile }}」？</option>
                <option v-for="seat in seats.filter((entry) => entry !== effect.source)" :key="seat" :value="seat">{{ name(seat) }}</option>
              </select>
              <button type="submit" class="button button-secondary" :disabled="!room.canSend || game.status === 'countering' || !curseVictim[effect.id] && curseVictim[effect.id] !== 0">触发诅咒</button>
            </form>
          </li>
        </ul>
      </section>
      <section v-if="host" class="panel flow">
        <h2>房主操作</h2>
        <div class="actions">
          <button v-if="snapshot.settings.kongBonus || game.omen === 'storm'" type="button" class="button button-secondary" :disabled="!room.canSend || !playing" @click="openHostDialog('kong')">登记杠牌奖励</button>
          <button v-if="snapshot.settings.bonusEveryRounds" type="button" class="button button-secondary" :disabled="!room.canSend || !game.canCompleteRound" @click="openHostDialog('round')">确认完成一圈</button>
          <button type="button" class="button button-danger" :disabled="!room.canSend || game.status === 'countering'" @click="openHostDialog('end')">结束本局</button>
        </div>
      </section>
    </template>
    <section class="panel flow" aria-labelledby="logs-title">
      <h2 id="logs-title">公开记录</h2>
      <p v-if="!logs.length" class="muted">暂无记录。</p>
      <ol v-else class="record-list record-scroll">
        <li v-for="entry in logs" :key="entry.id"><span class="muted">第 {{ entry.turn }} 回合</span><span>{{ entry.text }}</span></li>
      </ol>
    </section>
    <ModalDialog v-if="card && selected" :title="card.name" @dismiss="selection = undefined">
      <SkillInfo :card="card" />
      <template v-if="card.effectKey === 'copy-last-skill'">
        <p v-if="effective">将复制「{{ effective.name }}」。</p>
        <p v-else class="notice">目前没有可复制的技能。</p>
        <SkillInfo v-if="effective" :card="effective" />
      </template>
      <p v-if="card.type === 'response'">这张牌只能在有人出牌后的反制窗口使用。</p>
      <p v-if="playHint && card.type !== 'response'" class="notice" role="status">{{ playHint }}</p>
      <PlayChoices v-if="playing && effective && card.type !== 'response' && !overLimit && !playHint" :key="selected.instanceId" :skill-id="effective.id" :snapshot="snapshot" @change="playOptions = $event" />
      <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
      <div v-if="game.status !== 'finished'" class="actions">
        <button v-if="playing && card.type !== 'response' && effective && !overLimit" type="button" class="button button-primary" :disabled="!room.canSend || !playOptions || !!playHint" @click="play">宣布使用</button>
        <button v-if="keepEffect && game.status !== 'countering'" type="button" class="button button-gold" :disabled="!room.canSend || keepEffect.keepCardId === selected.instanceId" @click="keep">{{ keepEffect.keepCardId === selected.instanceId ? '已选为留下的牌' : '留到下一局' }}</button>
        <button v-if="playing" type="button" class="button button-danger" :disabled="!room.canSend" @click="discard">弃掉这张牌</button>
      </div>
    </ModalDialog>
    <ModalDialog v-if="hostDialog" :title="hostTitles[hostDialog]" @dismiss="hostDialog = undefined">
      <form class="flow" @submit.prevent="submitHostDialog">
        <template v-if="hostDialog === 'advance'">
          <label class="field">{{ claimed ? `谁碰或杠了${name(game.currentSeat)}的牌` : '下一位玩家' }}<select v-model="nextSeat">
            <option value="" disabled>请选择</option><option v-for="seat in seats.filter((entry) => !claimed || entry !== game.currentSeat)" :key="seat" :value="seat">{{ name(seat) }}</option>
          </select></label>
          <label class="check-field"><input v-model="claimed" type="checkbox" />是碰或杠（被碰杠的人获得补牌机会）。不勾选则只是调整下一位。</label>
        </template>
        <template v-else-if="hostDialog === 'kong'">
          <label class="field">完成杠牌的玩家<select v-model="kongSeat"><option v-for="seat in seats" :key="seat" :value="seat">{{ name(seat) }}</option></select></label>
          <label class="field">此玩家本回合第几次杠牌<select v-model="kongOrdinal"><option v-for="ordinal in 4" :key="ordinal" :value="ordinal">第 {{ ordinal }} 次</option></select></label>
        </template>
        <p v-else-if="hostDialog === 'round'">请在线下确认已完成一圈。达到设置的圈数时，会给每人发放补牌机会。</p>
        <template v-else>
          <label class="field">谁胡了<select v-model="winner"><option value="">流局</option><option v-for="seat in seats" :key="seat" :value="seat">{{ name(seat) }}</option></select></label>
          <label class="field">谁点炮<select v-model="dealtIn"><option value="">没人点炮（自摸或流局）</option><option v-for="seat in seats.filter((entry) => entry !== winner)" :key="seat" :value="seat">{{ name(seat) }}</option></select></label>
          <p class="muted">点炮的人下一局多发技能牌；背锅侠、结盟、预言家会按这里的结果结算。</p>
        </template>
        <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
        <button type="submit" class="button button-primary" :disabled="!room.canSend || (hostDialog === 'advance' && nextSeat === '')">确认{{ hostDialog === 'end' ? '结束' : '' }}</button>
      </form>
    </ModalDialog>
  </div>
</template>
