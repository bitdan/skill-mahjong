<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { policyFor } from '@skill-mahjong/core'
import { seats, type PlayOptions, type RoomSnapshot, type Seat } from '@skill-mahjong/shared'
import { playerName } from '../lib/seats'

const props = defineProps<{ skillId: string, snapshot: RoomSnapshot }>()
const emit = defineEmits<{ change: [options: PlayOptions | null] }>()
const target = ref<Seat | ''>('')
const tile = ref('')
const suit = ref<NonNullable<PlayOptions['suit']> | ''>('')
const amount = ref<number | ''>('')
const confirmed = ref(false)

const suits = ['万', '筒', '条'] as const
const suitGroups = suits.map((name) => ({
  name: `${name}子`, tiles: Array.from({ length: 9 }, (_, index) => `${index + 1}${name}`),
}))
const tileGroups = [...suitGroups, { name: '字牌', tiles: ['东', '南', '西', '北', '中', '发', '白'] }]
const policy = computed(() => policyFor(props.skillId))
const targetSeats = computed((): Seat[] => {
  if (policy.value.target === 'any') return [...seats]
  if (policy.value.target === 'opponent') return seats.filter((seat) => seat !== props.snapshot.selfSeat)
  return []
})
const targetLabel = computed(() => policy.value.target === 'any' ? '目标玩家（可选自己）' : '目标玩家')

watchEffect(() => {
  if (!confirmed.value ||
    (targetSeats.value.length > 0 && (target.value === '' || !targetSeats.value.includes(target.value))) ||
    (policy.value.tile && !tile.value) || (policy.value.suit && !suit.value) ||
    (policy.value.amount && amount.value === '')) {
    emit('change', null)
    return
  }
  const options: PlayOptions = { conditionsConfirmed: true }
  if (targetSeats.value.length && target.value !== '') options.targets = [target.value]
  if (policy.value.tile) options.tile = tile.value
  if (policy.value.suit && suit.value) options.suit = suit.value
  if (policy.value.amount && amount.value !== '') options.amount = amount.value
  emit('change', options)
})
</script>

<template>
  <div class="flow play-choices">
    <label v-if="targetSeats.length" class="field">{{ targetLabel }}<select v-model="target">
      <option value="" disabled>请选择</option><option v-for="entry in targetSeats" :key="entry" :value="entry">{{ playerName(snapshot, entry) }}{{ entry === snapshot.selfSeat ? '（自己）' : '' }}</option>
    </select></label>
    <label v-if="policy.suit" class="field">指定一门花色<select v-model="suit">
      <option value="" disabled>请选择</option><option v-for="entry in suits" :key="entry" :value="entry">{{ entry }}子</option>
    </select></label>
    <label v-if="policy.tile" class="field">指定一种麻将牌<select v-model="tile">
      <option value="" disabled>请选择</option>
      <optgroup v-for="group in tileGroups" :key="group.name" :label="group.name"><option v-for="entry in group.tiles" :key="entry">{{ entry }}</option></optgroup>
    </select></label>
    <label v-if="policy.amount" class="field">更换牌数<select v-model="amount">
      <option value="" disabled>请选择</option><option v-for="entry in 3" :key="entry" :value="entry">{{ entry }} 张</option>
    </select></label>
    <label class="check-field"><input v-model="confirmed" type="checkbox" />我已核对牌桌上的使用时机、目标和线下条件。</label>
  </div>
</template>
