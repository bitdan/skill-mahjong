<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { getOmen, omens } from '@skill-mahjong/cards'
import { roomSettingsSchema, type PoolConfig, type RoomSettings, type RoomSnapshot } from '@skill-mahjong/shared'
import { useRoomStore } from '../stores/room'
import { poolNames, poolSize } from '../lib/pool'
import PoolEditor from './PoolEditor.vue'
import ModalDialog from './ModalDialog.vue'

// 房间设置只剩三项：起手张数、牌池、天象。房主点标签直接改，改完全桌立即同步
const props = defineProps<{ snapshot: RoomSnapshot }>()
const room = useRoomStore()
const isHost = computed(() => props.snapshot.selfSeat === props.snapshot.hostSeat)
const settings = computed(() => props.snapshot.settings)
const editing = ref<'initial' | 'pool' | 'omen'>()
const poolDraft = shallowRef<PoolConfig>()
const validation = ref('')

const omenLabel = computed(() => {
  const { omens: enabled, fixedOmen } = settings.value
  if (!enabled) return '关闭'
  return fixedOmen ? `「${getOmen(fixedOmen)?.name}」` : '每局随机'
})

function open(item: 'initial' | 'pool' | 'omen') {
  if (!isHost.value) return
  validation.value = ''
  room.error = ''
  if (item === 'pool') poolDraft.value = structuredClone(settings.value.pool)
  editing.value = item
}

async function save(patch: Partial<RoomSettings>) {
  const next: RoomSettings = { ...settings.value, ...patch }
  if (patch.omens !== undefined) delete next.fixedOmen
  if (patch.fixedOmen) next.fixedOmen = patch.fixedOmen
  const parsed = roomSettingsSchema.safeParse(next)
  if (!parsed.success) { validation.value = '设置无效，请重试。'; return }
  if (poolSize(parsed.data.pool) < Math.max(1, parsed.data.initialCards * 4)) {
    validation.value = '牌池不够发四个人的起手牌。'
    return
  }
  if (await room.send({ type: 'configure', settings: parsed.data })) editing.value = undefined
}
</script>

<template>
  <div class="setting-chips" :aria-label="isHost ? '牌桌设置，点击修改' : '牌桌设置'">
    <button type="button" class="chip" :disabled="!isHost" @click="open('initial')"><small>起手</small>{{ settings.initialCards }} 张</button>
    <button type="button" class="chip" :disabled="!isHost" @click="open('pool')"><small>牌池</small>{{ poolNames[settings.pool.mode] }} {{ poolSize(settings.pool) }}</button>
    <button type="button" class="chip" :disabled="!isHost" @click="open('omen')"><small>天象</small>{{ omenLabel }}</button>
  </div>
  <ModalDialog v-if="editing === 'initial'" title="起手张数" @dismiss="editing = undefined">
    <p class="muted">开局时每人发几张技能牌。</p>
    <div class="choice-row">
      <button v-for="count in [1, 2, 3, 4]" :key="count" type="button" class="chip" :class="{ active: count === settings.initialCards }" :disabled="!room.canSend" @click="save({ initialCards: count })">{{ count }} 张</button>
    </div>
    <p v-if="validation || room.error" class="notice warning" role="alert">{{ validation || room.error }}</p>
  </ModalDialog>
  <ModalDialog v-if="editing === 'omen'" title="天象牌" @dismiss="editing = undefined">
    <p class="muted">每局开局翻一张全场规则牌，大家线下照着打。</p>
    <div class="choice-list">
      <button type="button" class="chip" :class="{ active: settings.omens && !settings.fixedOmen }" :disabled="!room.canSend" @click="save({ omens: true })">每局随机</button>
      <button type="button" class="chip" :class="{ active: !settings.omens }" :disabled="!room.canSend" @click="save({ omens: false })">关闭</button>
      <button v-for="omen in omens" :key="omen.id" type="button" class="chip chip-wide" :class="{ active: settings.fixedOmen === omen.id }" :disabled="!room.canSend" @click="save({ omens: true, fixedOmen: omen.id as RoomSettings['fixedOmen'] })"><b>{{ omen.name }}</b>{{ omen.summary }}</button>
    </div>
    <p v-if="validation || room.error" class="notice warning" role="alert">{{ validation || room.error }}</p>
  </ModalDialog>
  <ModalDialog v-if="editing === 'pool' && poolDraft" title="牌池" @dismiss="editing = undefined">
    <form class="flow" @submit.prevent="save({ pool: poolDraft! })">
      <PoolEditor :model-value="poolDraft" :min-cards="Math.max(1, settings.initialCards * 4)" @update:model-value="poolDraft = $event" />
      <p v-if="validation || room.error" class="notice warning" role="alert">{{ validation || room.error }}</p>
      <button type="submit" class="button button-primary" :disabled="!room.canSend">保存牌池</button>
    </form>
  </ModalDialog>
</template>
