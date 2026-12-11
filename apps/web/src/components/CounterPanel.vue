<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { getCard } from '@skill-mahjong/cards'
import { insertableSkillIds } from '@skill-mahjong/core'
import type { GameView, PendingView, PlayOptions, RoomSnapshot, Seat } from '@skill-mahjong/shared'
import { useRoomStore } from '../stores/room'
import { playerName } from '../lib/seats'
import ModalDialog from './ModalDialog.vue'
import PlayChoices from './PlayChoices.vue'
import SkillInfo from './SkillInfo.vue'

const props = defineProps<{ snapshot: RoomSnapshot, game: GameView, pending: PendingView }>()
const room = useRoomStore()
const selected = ref('')
const target = ref<Seat | ''>('')
const insertId = ref('')
const insertOptions = ref<PlayOptions | null>(null)
const confirmed = ref(false)
const open = ref(props.pending.counters.length > 0 && !props.pending.myResponded && room.network)
const now = ref(Date.now())
const remaining = computed(() => Math.max(0, Math.ceil((props.pending.deadline - now.value - room.serverOffset) / 1000)))
const card = computed(() => getCard(props.pending.effectiveSkillId))
const pendingName = computed(() => {
  const effect = card.value?.name ?? props.pending.effectiveSkillId
  return props.pending.skillId === '32' ? `复读机（${effect}）` : effect
})
const actor = computed(() => playerName(props.snapshot, props.pending.actor))
const targets = computed(() => props.pending.targets.map((seat) => playerName(props.snapshot, seat)).join('、'))
const options = computed(() => props.pending.counters.flatMap((option) => {
  const info = props.game.hand.find((entry) => entry.instanceId === option.cardInstanceId)
  const skill = info && getCard(info.skillId)
  return skill ? [{ ...option, skill }] : []
}))
const option = computed(() => options.value.find((entry) => entry.cardInstanceId === selected.value))
const needsTarget = computed(() => option.value && ['27', '28'].includes(option.value.skill.id))
const insertable = new Set<string>(insertableSkillIds)
const inserts = computed(() => props.game.phase === 'after_draw' ? props.game.hand.filter((entry) => insertable.has(entry.skillId)) : [])
const inserted = computed(() => inserts.value.find((entry) => entry.instanceId === insertId.value))
const canRespond = computed(() => remaining.value > 0 && !props.pending.myResponded && room.canSend)
const choiceNames = { wild_win: '万物皆可胡', banish: '时间放逐', exchange: '命运交换' }
const details = computed(() => {
  const { choice, tile, amount } = props.pending.options
  return [
    targets.value ? `影响玩家：${targets.value}` : '',
    choice ? `选择：${choiceNames[choice]}` : '',
    tile ? `指定牌：${tile}` : '',
    amount ? `数量：${amount} 张` : '',
  ].filter(Boolean)
})

let interval: number | undefined
onMounted(() => { interval = window.setInterval(() => { now.value = Date.now() }, 200) })
onUnmounted(() => window.clearInterval(interval))

function selectCounter() {
  target.value = ''
  insertId.value = ''
  insertOptions.value = null
  confirmed.value = false
  room.error = ''
}

async function submit() {
  if (!option.value || !canRespond.value) return
  if ((needsTarget.value && target.value === '') || (option.value.insert && (!inserted.value || !insertOptions.value)) ||
    (option.value.skill.id === '37' && !confirmed.value)) return
  const sent = await room.send({
    type: 'counter', pendingId: props.pending.id, cardInstanceId: option.value.cardInstanceId,
    ...(needsTarget.value && target.value !== '' ? { target: target.value } : {}),
    ...(option.value.insert && inserted.value && insertOptions.value ? { insert: { cardInstanceId: inserted.value.instanceId, options: insertOptions.value } } : {}),
    ...(option.value.skill.id === '37' ? { conditionsConfirmed: confirmed.value } : {}),
  })
  if (sent) open.value = false
}

async function pass() {
  if (canRespond.value && await room.send({ type: 'pass', pendingId: props.pending.id })) open.value = false
}
</script>

<template>
  <section class="panel reaction-panel flow" aria-labelledby="pending-title">
    <div class="section-heading">
      <div><h2 id="pending-title">还有人反制吗？</h2><p>{{ actor }}使用了「{{ pendingName }}」。</p></div>
      <strong class="timer" :aria-label="`剩余 ${remaining} 秒`">{{ remaining }}秒</strong>
    </div>
    <p v-if="details.length">{{ details.join(' · ') }}</p>
    <p>先暂停实体麻将操作，等待服务器结算。</p>
    <p v-if="pending.myResponded" class="muted" role="status">响应已提交。</p>
    <p v-else-if="!remaining" class="muted" role="status">响应时间已到，等待结算。</p>
    <p v-else-if="!options.length" class="muted">当前没有可用的反制牌。</p>
    <button v-else type="button" class="button button-primary" :disabled="!canRespond" @click="open = true">查看反制牌</button>
  </section>
  <ModalDialog v-if="open && !pending.myResponded" title="反制机会" @dismiss="open = false">
    <div class="section-heading"><p>{{ actor }}使用「{{ pendingName }}」。</p><strong class="timer">{{ remaining }}秒</strong></div>
    <p v-if="details.length">{{ details.join(' · ') }}</p>
    <SkillInfo v-if="card" :card="card" />
    <label class="field">选择反制牌<select v-model="selected" @change="selectCounter">
      <option value="" disabled>请选择</option><option v-for="entry in options" :key="entry.cardInstanceId" :value="entry.cardInstanceId">{{ entry.skill.name }}</option>
    </select></label>
    <p v-if="option">{{ option.skill.description }}</p>
    <label v-if="needsTarget && option" class="field">改指定为<select v-model="target">
      <option value="" disabled>请选择</option><option v-for="entry in option.validTargets" :key="entry" :value="entry">{{ playerName(snapshot, entry) }}</option>
    </select></label>
    <template v-if="option?.insert">
      <label class="field">抢先使用的主动技能<select v-model="insertId" @change="insertOptions = null">
        <option value="" disabled>请选择</option><option v-for="entry in inserts" :key="entry.instanceId" :value="entry.instanceId">{{ getCard(entry.skillId)?.name }}</option>
      </select></label>
      <PlayChoices v-if="inserted" :key="inserted.instanceId" :skill-id="inserted.skillId" :snapshot="snapshot" @change="insertOptions = $event" />
    </template>
    <label v-if="option?.skill.id === '37'" class="check-field"><input v-model="confirmed" type="checkbox" />我已核对所有受影响玩家的暗手牌及牌墙补摸条件。</label>
    <p v-if="!remaining" class="notice" role="status">响应时间已到，等待结算。</p>
    <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
    <div class="actions">
      <button type="button" class="button button-primary" :disabled="!canRespond || !option || (needsTarget && target === '') || (option.insert && !insertOptions) || (option.skill.id === '37' && !confirmed)" @click="submit">提交反制</button>
      <button type="button" class="button button-secondary" :disabled="!canRespond" @click="pass">放弃响应</button>
    </div>
  </ModalDialog>
</template>
