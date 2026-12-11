<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { getCard } from '@skill-mahjong/cards'
import type { GameView, PendingView, RoomSnapshot, Seat } from '@skill-mahjong/shared'
import { useRoomStore } from '../stores/room'
import { playerName } from '../lib/seats'
import ModalDialog from './ModalDialog.vue'
import SkillInfo from './SkillInfo.vue'

const props = defineProps<{ snapshot: RoomSnapshot, game: GameView, pending: PendingView }>()
const room = useRoomStore()
const selected = ref('')
const target = ref<Seat | ''>('')
const open = ref(false)
const now = ref(Date.now())
const remaining = computed(() => Math.max(0, Math.ceil((props.pending.deadline - now.value - room.serverOffset) / 1000)))
const card = computed(() => getCard(props.pending.effectiveSkillId))
const pendingName = computed(() => {
  const effect = card.value?.name ?? props.pending.effectiveSkillId
  return props.pending.skillId !== props.pending.effectiveSkillId ? `复读机（${effect}）` : effect
})
const name = (seat: Seat) => playerName(props.snapshot, seat)
const actor = computed(() => name(props.pending.actor))
const targets = computed(() => props.pending.targets.map(name).join('、'))
const chain = computed(() => props.pending.chain.map((link, index) => ({
  key: `${index}-${link.skillId}`,
  layer: index + 1,
  text: `${name(link.seat)}打出「${getCard(link.skillId)?.name ?? link.skillId}」${link.target === undefined ? '' : `，甩给${name(link.target)}`}`,
})))
// 按当前反制链推算：如果现在没人再接，会发生什么。
const outlook = computed(() => {
  const { effectiveTargets, effectiveActor } = props.pending
  if (!effectiveTargets.length) return '现在结算：这张牌被取消。'
  const who = effectiveTargets.map(name).join('、')
  return effectiveActor === props.pending.actor && who === targets.value
    ? '现在结算：按原样生效。'
    : `现在结算：由${name(effectiveActor)}对${who}生效。`
})
const options = computed(() => props.pending.counters.flatMap((option) => {
  const info = props.game.hand.find((entry) => entry.instanceId === option.cardInstanceId)
  const skill = info && getCard(info.skillId)
  return skill ? [{ ...option, skill }] : []
}))
const option = computed(() => options.value.find((entry) => entry.cardInstanceId === selected.value))
const needsTarget = computed(() => option.value?.skill.effectKey === 'redirect-skill')
const canRespond = computed(() => remaining.value > 0 && room.canSend)
const details = computed(() => {
  const { tile, suit, amount } = props.pending.options
  return [
    targets.value ? `目标：${targets.value}` : '',
    tile ? `指定牌：${tile}` : '',
    suit ? `花色：${suit}子` : '',
    amount ? `数量：${amount} 张` : '',
  ].filter(Boolean)
})

let interval: number | undefined
onMounted(() => { interval = window.setInterval(() => { now.value = Date.now() }, 200) })
onUnmounted(() => window.clearInterval(interval))

function selectCounter() {
  target.value = ''
  room.error = ''
}

async function submit() {
  if (!option.value || !canRespond.value || (needsTarget.value && target.value === '')) return
  const sent = await room.send({
    type: 'counter', pendingId: props.pending.id, cardInstanceId: option.value.cardInstanceId,
    ...(needsTarget.value && target.value !== '' ? { target: target.value } : {}),
  })
  if (sent) {
    open.value = false
    selected.value = ''
  }
}

async function pass() {
  if (canRespond.value && await room.send({ type: 'pass', pendingId: props.pending.id })) open.value = false
}
</script>

<template>
  <!-- 手里没有能接的反制牌：只显示一行状态，不打断线下牌局 -->
  <p v-if="!options.length" class="notice counter-strip" role="status">
    <span>{{ actor }}使用了「{{ pendingName }}」<template v-if="targets">，目标{{ targets }}</template><template v-if="chain.length">，已被反制 {{ chain.length }} 层</template>。</span>
    <strong :key="pending.deadline" class="timer" :aria-label="`剩余 ${remaining} 秒`">{{ remaining }}秒</strong>
  </p>
  <section v-else class="panel reaction-panel flow" aria-labelledby="pending-title">
    <div class="section-heading">
      <div><h2 id="pending-title">还有人反制吗？</h2><p>{{ actor }}使用了「{{ pendingName }}」。</p></div>
      <strong :key="pending.deadline" class="timer" :aria-label="`剩余 ${remaining} 秒`">{{ remaining }}秒</strong>
    </div>
    <p v-if="details.length">{{ details.join(' · ') }}</p>
    <ol v-if="chain.length" class="chain-list" aria-label="反制链">
      <li v-for="link in chain" :key="link.key"><span class="chain-layer">{{ link.layer }}</span>{{ link.text }}</li>
    </ol>
    <p class="chain-outlook">{{ outlook }}</p>
    <p class="muted">有人接牌，所有人重新计时。</p>
    <p v-if="!remaining" class="muted" role="status">响应时间已到，等待结算。</p>
    <template v-else>
      <p v-if="pending.myResponded" class="muted" role="status">你已表态不接；有人再接牌时可以重新出手。</p>
      <div class="actions">
        <button type="button" class="button button-primary" :disabled="!canRespond" @click="open = true">接一张反制牌</button>
        <button v-if="!pending.myResponded" type="button" class="button button-secondary" :disabled="!canRespond" @click="pass">不接</button>
      </div>
    </template>
  </section>
  <ModalDialog v-if="open" title="反制机会" @dismiss="open = false">
    <div class="section-heading"><p>{{ actor }}使用「{{ pendingName }}」。</p><strong class="timer">{{ remaining }}秒</strong></div>
    <p class="chain-outlook">{{ outlook }}</p>
    <SkillInfo v-if="card" :card="card" />
    <label class="field">选择反制牌<select v-model="selected" @change="selectCounter">
      <option value="" disabled>请选择</option><option v-for="entry in options" :key="entry.cardInstanceId" :value="entry.cardInstanceId">{{ entry.skill.name }}</option>
    </select></label>
    <p v-if="option">{{ option.skill.description }}</p>
    <label v-if="needsTarget && option" class="field">甩给<select v-model="target">
      <option value="" disabled>请选择</option><option v-for="entry in option.validTargets" :key="entry" :value="entry">{{ name(entry) }}</option>
    </select></label>
    <p v-if="!remaining" class="notice" role="status">响应时间已到，等待结算。</p>
    <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
    <div class="actions">
      <button type="button" class="button button-primary" :disabled="!canRespond || !option || (needsTarget && target === '')" @click="submit">打出反制</button>
      <button type="button" class="button button-secondary" :disabled="!canRespond" @click="open = false">再想想</button>
    </div>
  </ModalDialog>
</template>
