<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { getCard } from '@skill-mahjong/cards'
import { seats, type GameView, type PlayOptions, type RoomSnapshot, type Seat } from '@skill-mahjong/shared'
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
const claimed = ref(false)
const replacementDraw = ref(false)
const replayable = ref(false)
const kongSeat = ref<Seat>(props.game.currentSeat)
const kongOrdinal = ref(1)
const winner = ref<Seat | ''>('')
const clearWild = ref(false)
const selected = computed(() => props.game.hand.find((entry) => entry.instanceId === selection.value))
const card = computed(() => selected.value ? getCard(selected.value.skillId) : undefined)
const effective = computed(() => {
  if (card.value?.id !== '32') return card.value
  const previous = props.game.lastSkillId
  return previous && !['32', '38'].includes(previous) ? getCard(previous) : undefined
})
const host = computed(() => props.snapshot.selfSeat === props.snapshot.hostSeat)
const playing = computed(() => props.game.status === 'playing')
const overLimit = computed(() => props.game.mustDiscard)
const hasCards = computed(() => props.game.deckCount + props.game.discardCount > 0)
const wildcards = computed(() => props.game.effects.filter((effect) => effect.skillId === '12' && effect.source === props.snapshot.selfSeat))
const mayConfirm = computed(() => props.game.confirmation?.remainingSeats.includes(props.snapshot.selfSeat))
const playHint = computed(() => {
  if (!effective.value || !playing.value) return ''
  const game = props.game
  const self = props.snapshot.selfSeat
  const id = effective.value.id
  const myTurn = game.currentSeat === self
  if (game.effects.some((effect) => ['17', '21'].includes(effect.skillId) && effect.targets.includes(self))) return '你当前受到禁技效果。'
  if (myTurn && game.activeUsed >= props.snapshot.settings.activeLimit) return '本回合主动技能次数已用完。'
  if (card.value?.id === '32' && !myTurn) return '复读机只能在自己的回合使用。'
  if (id === '05') return !myTurn && game.phase === 'before_draw' ? '' : '请在另一位玩家摸牌前使用。'
  if (id === '36') return game.canReplay ? '' : '需房主确认上一回合可以回溯，并在本回合摸牌前使用。'
  if (['02', '04', '11', '19', '33'].includes(id)) return myTurn && game.phase === 'before_draw' ? '' : '请在自己摸牌前使用。'
  if (['38', '40'].includes(id) && myTurn && game.phase === 'after_draw' && !game.drewTile) return '这张牌需要在实际摸牌或杠后补摸后使用。'
  return myTurn && game.phase === 'after_draw' ? '' : '请在自己摸牌后、出牌前使用。'
})
const hand = computed(() => props.game.hand.flatMap((instance) => {
  const info = getCard(instance.skillId)
  return info ? [{ instance, info }] : []
}))
const logs = computed(() => [...props.game.logs].reverse())
const phaseNames = { before_draw: '摸牌前', after_draw: '出牌前', after_discard: '出牌后' }
const advanceLabels = { before_draw: '已完成摸牌', after_draw: '已完成出牌', after_discard: '推进到下一回合' }
const hostTitles = { advance: '推进到下一回合', kong: '登记杠牌奖励', round: '确认完成一圈', end: '结束本局' }
const confirmationTitles = { recheck: '核对线下条件', win: '确认胡牌', effect: '线下执行', dispute: '处理线下争议' }

watch(() => props.game.status, (status) => {
  if (status !== 'playing') {
    selection.value = undefined
    hostDialog.value = undefined
  }
})
watch(() => props.game.confirmation?.id, () => { clearWild.value = false })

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

function openHostDialog(dialog: NonNullable<typeof hostDialog.value>) {
  room.error = ''
  hostDialog.value = dialog
  nextSeat.value = ''
  claimed.value = false
  replacementDraw.value = false
  replayable.value = false
  kongSeat.value = props.game.currentSeat
  kongOrdinal.value = 1
  winner.value = ''
}

async function advance() {
  if (props.game.phase !== 'after_discard') {
    await room.send({ type: 'advance' })
    return
  }
  openHostDialog('advance')
}

async function submitHostDialog() {
  switch (hostDialog.value) {
    case 'advance':
      if (claimed.value && nextSeat.value === '') return
      if (await room.send({
        type: 'advance',
        ...(nextSeat.value === '' ? {} : { nextSeat: nextSeat.value }),
        ...(claimed.value ? { claimed: true, ...(replacementDraw.value ? { replacementDraw: true } : {}) } : {}),
        ...(!claimed.value && replayable.value ? { replayable: true } : {}),
      })) hostDialog.value = undefined
      break
    case 'kong':
      if (await room.send({ type: 'awardKong', seat: kongSeat.value, ordinal: kongOrdinal.value })) hostDialog.value = undefined
      break
    case 'round':
      if (await room.send({ type: 'completeRound' })) hostDialog.value = undefined
      break
    case 'end':
      if (await room.send({ type: 'end', ...(winner.value === '' ? {} : { winner: winner.value }) })) hostDialog.value = undefined
      break
  }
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
        <h2 id="result-title">{{ game.winner === null ? '本局流局' : `${playerName(snapshot, game.winner)}获胜` }}</h2>
        <button v-if="host" type="button" class="button button-gold" :disabled="!room.canSend" @click="room.send({ type: 'restart' })">再开一局</button>
        <p v-else>等待房主开启下一局。</p>
      </div>
    </section>
    <template v-else>
      <section class="panel turn-banner" aria-label="回合状态">
        <div><span>第 {{ game.turn }} 回合 · 已完成 {{ game.rounds }} 圈</span><h2>{{ game.currentSeat === snapshot.selfSeat ? '轮到你了' : `轮到${playerName(snapshot, game.currentSeat)}` }}</h2></div>
        <div><strong>{{ phaseNames[game.phase] }}</strong><span>{{ game.direction === 1 ? '正常轮转' : '反向轮转' }}</span></div>
      </section>
      <div class="stat-row">
        <div><span>牌堆</span><strong>{{ game.deckCount }}</strong></div>
        <div><span>弃牌</span><strong>{{ game.discardCount }}</strong></div>
        <div><span>手牌</span><strong>{{ game.hand.length }}/{{ snapshot.settings.handLimit }}</strong></div>
      </div>
      <CounterPanel v-if="game.pending" :key="game.pending.id" :snapshot="snapshot" :game="game" :pending="game.pending" />
      <section v-if="game.confirmation" class="panel reaction-panel flow" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{{ confirmationTitles[game.confirmation.kind] }}</h2>
        <p>{{ game.confirmation.instruction }}</p>
        <p v-if="game.confirmation.remainingSeats.length" class="muted">等待确认：{{ game.confirmation.remainingSeats.map((seat) => playerName(snapshot, seat)).join('、') }}</p>
        <label v-if="wildcards.length && mayConfirm && game.confirmation.kind === 'effect'" class="check-field"><input v-model="clearWild" type="checkbox" />本次操作中，我的{{ wildcards.length > 1 ? '所有' : '' }}万能牌已被交换或打出。</label>
        <div v-if="mayConfirm" class="actions">
          <button type="button" class="button button-primary" :disabled="!room.canSend" @click="confirm(game.confirmation.kind === 'effect' ? undefined : true)">{{ game.confirmation.kind === 'effect' ? '确认已执行' : game.confirmation.kind === 'win' ? '确认胡牌' : '条件满足' }}</button>
          <button type="button" class="button button-secondary" :disabled="!room.canSend" @click="confirm(false)">{{ game.confirmation.kind === 'win' ? '无法胡牌' : '条件不足' }}</button>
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
        <p v-if="overLimit" class="notice warning" role="status">手牌已超过上限，打开一张手牌并弃掉后再行动。</p>
        <p v-else-if="!hasCards && game.drawCredits > 0" class="notice" role="status">暂时无牌可抽。</p>
        <p v-if="!hand.length" class="muted">手中没有技能牌。</p>
        <div class="hand-grid">
          <SkillCard v-for="{ instance, info } in hand" :key="instance.instanceId" :card="info" @select="showCard(instance.instanceId)" />
        </div>
      </section>
      <section v-if="game.effects.length" class="panel flow" aria-labelledby="effect-title">
        <h2 id="effect-title">持续效果</h2>
        <ul class="record-list">
          <li v-for="effect in game.effects" :key="effect.id">
            <strong>{{ getCard(effect.skillId)?.name ?? effect.skillId }}<template v-if="effect.targets.length"> · {{ effect.targets.map((seat) => playerName(snapshot, seat)).join('、') }}</template></strong>
            <span>{{ effect.description }}</span>
            <span v-if="effect.remaining !== undefined" class="muted">{{ effect.skillId === '23' ? `封锁剩余 ${effect.remaining} 张正常出牌` : `还需跳过 ${effect.remaining} 次正常回合` }}</span>
            <button v-if="effect.skillId === '12' && effect.source === snapshot.selfSeat" type="button" class="button button-secondary" :disabled="!room.canSend || game.status === 'countering'" @click="room.send({ type: 'expireWild', effectId: effect.id })">报告此万能牌已打出或交换</button>
          </li>
        </ul>
      </section>
      <section v-if="host" class="panel flow">
        <h2>房主操作</h2>
        <div class="actions">
          <button type="button" class="button button-primary" :disabled="!room.canSend || !playing" @click="advance">{{ advanceLabels[game.phase] }}</button>
          <button v-if="snapshot.settings.kongBonus" type="button" class="button button-secondary" :disabled="!room.canSend || !playing" @click="openHostDialog('kong')">登记杠牌奖励</button>
          <button type="button" class="button button-secondary" :disabled="!room.canSend || !game.canCompleteRound" @click="openHostDialog('round')">确认完成一圈</button>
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
      <template v-if="card.id === '32'">
        <p v-if="effective">将复制「{{ effective.name }}」。</p>
        <p v-else class="notice">目前没有可复制的技能。</p>
        <SkillInfo v-if="effective" :card="effective" />
      </template>
      <p v-if="card.type === 'response'">这张牌只能在合适的反制窗口使用。</p>
      <p v-if="playHint && card.type !== 'response'" class="notice" role="status">{{ playHint }}</p>
      <PlayChoices v-if="playing && effective && card.type !== 'response' && !overLimit && !playHint" :key="selected.instanceId" :skill-id="effective.id" :snapshot="snapshot" @change="playOptions = $event" />
      <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
      <div v-if="playing" class="actions">
        <button v-if="card.type !== 'response' && effective && !overLimit" type="button" class="button button-primary" :disabled="!room.canSend || !playOptions || !!playHint" @click="play">宣布使用</button>
        <button type="button" class="button button-danger" :disabled="!room.canSend" @click="discard">弃掉这张牌</button>
      </div>
    </ModalDialog>
    <ModalDialog v-if="hostDialog" :title="hostTitles[hostDialog]" @dismiss="hostDialog = undefined">
      <form class="flow" @submit.prevent="submitHostDialog">
        <template v-if="hostDialog === 'advance'">
          <label class="field">下一位玩家<select v-model="nextSeat">
            <option value="">按当前方向自动轮转</option><option v-for="seat in seats" :key="seat" :value="seat">{{ playerName(snapshot, seat) }}</option>
          </select></label>
          <label class="check-field"><input v-model="claimed" type="checkbox" />下一位因吃、碰或杠接手，已进入出牌阶段。</label>
          <label v-if="claimed" class="check-field"><input v-model="replacementDraw" type="checkbox" />下一位实体杠后已补摸一张。</label>
          <label v-if="!claimed" class="check-field"><input v-model="replayable" type="checkbox" />上一回合的摸打可重做，没有吃碰杠胡或不可撤销操作。</label>
        </template>
        <template v-else-if="hostDialog === 'kong'">
          <label class="field">完成杠牌的玩家<select v-model="kongSeat"><option v-for="seat in seats" :key="seat" :value="seat">{{ playerName(snapshot, seat) }}</option></select></label>
          <label class="field">此玩家本回合第几次杠牌<select v-model="kongOrdinal"><option v-for="ordinal in 4" :key="ordinal" :value="ordinal">第 {{ ordinal }} 次</option></select></label>
        </template>
        <p v-else-if="hostDialog === 'round'">请在线下确认已完成一圈。达到设置的圈数时，会给每人发放补牌资格。</p>
        <label v-else class="field">结果<select v-model="winner"><option value="">流局</option><option v-for="seat in seats" :key="seat" :value="seat">{{ playerName(snapshot, seat) }}胡牌</option></select></label>
        <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
        <button type="submit" class="button button-primary" :disabled="!room.canSend || (hostDialog === 'advance' && claimed && nextSeat === '')">确认{{ hostDialog === 'end' ? '结束' : '' }}</button>
      </form>
    </ModalDialog>
  </div>
</template>
