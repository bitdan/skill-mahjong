<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import QrcodeVue from 'qrcode.vue'
import { getOmen, omens } from '@skill-mahjong/cards'
import { roomSettingsSchema, type GameMode, type RoomSettings, type RoomSnapshot } from '@skill-mahjong/shared'
import { useRoomStore } from '../stores/room'
import { poolNames, poolSize } from '../lib/pool'
import PoolEditor from './PoolEditor.vue'
import ModalDialog from './ModalDialog.vue'

const props = defineProps<{ snapshot: RoomSnapshot }>()
const room = useRoomStore()
const invite = computed(() => new URL(`/join/${props.snapshot.code}`, import.meta.env.VITE_PUBLIC_URL || location.origin).href)
const isHost = computed(() => props.snapshot.selfSeat === props.snapshot.hostSeat)
const draft = shallowRef<RoomSettings>()
const copied = ref(false)
const validation = ref('')
const allSeated = computed(() => props.snapshot.players.length === 4)
const allConnected = computed(() => props.snapshot.players.every((player) => player.connected))

const numberFields = [
  { key: 'initialCards', label: '起手技能牌', min: 0, max: 10 },
  { key: 'handLimit', label: '技能牌上限', min: 1, max: 20 },
  { key: 'activeLimit', label: '每回合主动技能（0 为不限）', min: 0, max: 10 },
  { key: 'counterSeconds', label: '反制窗口（秒）', min: 1, max: 60 },
  { key: 'kongBonus', label: '杠牌补牌数', min: 0, max: 4 },
  { key: 'claimBonus', label: '被碰杠补牌数', min: 0, max: 4 },
  { key: 'bonusEveryRounds', label: '每隔几圈补牌（0 为关闭）', min: 0, max: 20 },
] as const
const modes: { id: GameMode, name: string, summary: string }[] = [
  { id: 'simple', name: '简单模式', summary: '只负责发牌、摸牌和公开出牌，规则由大家线下判断。' },
  { id: 'full', name: '完整模式', summary: 'App 当裁判：跟踪回合、反制窗口和技能结算。' },
]
const mode = computed(() => modes.find((entry) => entry.id === props.snapshot.settings.mode) ?? modes[0]!)
// 简单模式只用得到起手张数，其余是完整模式的规则参数
const visibleFields = computed(() => props.snapshot.settings.mode === 'simple'
  ? numberFields.filter((field) => field.key === 'initialCards')
  : numberFields)
const draftFields = computed(() => draft.value?.mode === 'simple'
  ? numberFields.filter((field) => field.key === 'initialCards')
  : numberFields)

async function setMode(next: GameMode) {
  if (next === props.snapshot.settings.mode) return
  await room.send({ type: 'configure', settings: { ...props.snapshot.settings, mode: next } })
}
const omenLabel = computed(() => {
  const { omens: enabled, fixedOmen } = props.snapshot.settings
  if (!enabled) return '关闭'
  return fixedOmen ? `指定「${getOmen(fixedOmen)?.name}」` : '每局随机'
})

function setOmen(value: string) {
  if (!draft.value) return
  const next = { ...draft.value, omens: value !== 'off' }
  delete next.fixedOmen
  if (value !== 'off' && value !== 'random') next.fixedOmen = value as NonNullable<RoomSettings['fixedOmen']>
  draft.value = next
}

function edit() {
  validation.value = ''
  room.error = ''
  draft.value = structuredClone(props.snapshot.settings)
}

async function copyInvite() {
  try {
    await navigator.clipboard.writeText(invite.value)
    copied.value = true
  } catch {
    copied.value = false
    const field = document.getElementById('invite-url')
    if (field instanceof HTMLInputElement) field.select()
  }
}

async function saveSettings() {
  if (!draft.value) return
  const parsed = roomSettingsSchema.safeParse(draft.value)
  if (!parsed.success) {
    validation.value = '请检查数值范围，起手牌数须在手牌上限以内。'
    return
  }
  if (poolSize(parsed.data.pool) < Math.max(1, parsed.data.initialCards * 4)) {
    validation.value = '牌池不足以发完四人的起手牌。'
    return
  }
  validation.value = ''
  if (await room.send({ type: 'configure', settings: parsed.data })) draft.value = undefined
}
</script>

<template>
  <div class="lobby-grid">
    <section class="panel flow invite-panel">
      <h2>邀请玩家</h2>
      <div class="invite-qr" role="img" :aria-label="'加入房间 ' + snapshot.code + ' 的二维码'">
        <QrcodeVue :value="invite" :size="148" :margin="4" level="M" />
      </div>
      <label class="field">邀请链接<input id="invite-url" type="url" :value="invite" readonly /></label>
      <button type="button" class="button button-secondary" @click="copyInvite">{{ copied ? '已复制邀请' : '复制邀请链接' }}</button>
    </section>
    <section class="panel flow">
      <h2>牌桌设置</h2>
      <div v-if="isHost" class="mode-switch" role="radiogroup" aria-label="对局模式">
        <button v-for="entry in modes" :key="entry.id" type="button" role="radio" :aria-checked="entry.id === mode.id" :class="{ active: entry.id === mode.id }" :disabled="!room.canSend" @click="setMode(entry.id)">{{ entry.name }}</button>
      </div>
      <p class="muted">{{ isHost ? mode.summary : `${mode.name}：${mode.summary}` }}</p>
      <dl class="details">
        <dt>牌池</dt><dd>{{ poolNames[snapshot.settings.pool.mode] }} · {{ poolSize(snapshot.settings.pool) }} 张</dd>
        <template v-for="field in visibleFields" :key="field.key">
          <dt>{{ field.label }}</dt><dd>{{ snapshot.settings[field.key] ?? 0 }}</dd>
        </template>
        <dt>天象牌</dt><dd>{{ omenLabel }}</dd>
      </dl>
      <div v-if="isHost" class="actions">
        <button type="button" class="button button-secondary" :disabled="!room.canSend" @click="edit">调整设置</button>
        <button type="button" class="button button-primary" :disabled="!room.canSend || !allSeated" @click="room.send({ type: 'start' })">开局发牌</button>
      </div>
      <p class="muted">{{ !allSeated ? `等待玩家入座（${snapshot.players.length}/4）` : !allConnected ? '四位玩家已入座，部分玩家离线。' : isHost ? '四位玩家已入座' : '等待房主开局' }}</p>
    </section>
    <ModalDialog v-if="draft" title="调整牌桌设置" @dismiss="draft = undefined">
      <form class="flow" @submit.prevent="saveSettings">
        <div class="settings-grid">
          <label v-for="field in draftFields" :key="field.key" class="field">{{ field.label }}
            <input type="number" :value="draft[field.key]" :min="field.min" :max="field.max" step="1" required @input="draft = { ...draft!, [field.key]: ($event.target as HTMLInputElement).valueAsNumber }" />
          </label>
        </div>
        <label class="field">天象牌<select :value="!draft.omens ? 'off' : draft.fixedOmen ?? 'random'" @change="setOmen(($event.target as HTMLSelectElement).value)">
          <option value="random">每局随机翻一张</option>
          <option value="off">关闭</option>
          <option v-for="omen in omens" :key="omen.id" :value="omen.id">指定「{{ omen.name }}」：{{ omen.summary }}</option>
        </select></label>
        <details class="settings-pool">
          <summary>调整牌池 <span>{{ poolNames[draft.pool.mode] }} · {{ poolSize(draft.pool) }} 张</span></summary>
          <PoolEditor :model-value="draft.pool" :min-cards="Math.max(1, draft.initialCards * 4)" @update:model-value="draft = { ...draft!, pool: $event }" />
        </details>
        <p v-if="validation || room.error" class="notice warning" role="alert">{{ validation || room.error }}</p>
        <button type="submit" class="button button-primary" :disabled="!room.canSend">保存牌桌设置</button>
      </form>
    </ModalDialog>
  </div>
</template>
