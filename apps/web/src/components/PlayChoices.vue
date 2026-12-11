<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { seats, type PlayOptions, type RoomSnapshot, type Seat } from '@skill-mahjong/shared'
import { playerName } from '../lib/seats'

const props = defineProps<{ skillId: string, snapshot: RoomSnapshot }>()
const emit = defineEmits<{ change: [options: PlayOptions | null] }>()
const target = ref<Seat | ''>('')
const nextTarget = ref<Seat | ''>('')
const choice = ref<NonNullable<PlayOptions['choice']> | ''>('')
const tile = ref('')
const amount = ref<number | ''>('')
const confirmed = ref(false)

const singleOpponent = ['01', '03', '06', '09', '11', '15', '24']
const singlePlayer = ['17', '18', '20', '22']
const choices = { wild_win: '万物皆可胡', banish: '时间放逐', exchange: '命运交换' }
const suitGroups = ['万', '筒', '条'].map((suit) => ({
  name: `${suit}子`, tiles: Array.from({ length: 9 }, (_, index) => `${index + 1}${suit}`),
}))
const tileGroups = [...suitGroups, { name: '字牌', tiles: ['东', '南', '西', '北', '中', '发', '白'] }]
const double = computed(() => props.skillId === '13')
const hasTile = computed(() => ['07', '24'].includes(props.skillId))
const hasAmount = computed(() => props.skillId === '16')
const targetSeats = computed(() => {
  if (double.value || singlePlayer.includes(props.skillId) || (props.skillId === '40' && choice.value === 'banish')) return [...seats]
  if (singleOpponent.includes(props.skillId) || (props.skillId === '40' && choice.value === 'exchange')) return seats.filter((seat) => seat !== props.snapshot.selfSeat)
  return []
})

watchEffect(() => {
  if (!confirmed.value || (props.skillId === '40' && !choice.value) ||
    (targetSeats.value.length > 0 && (target.value === '' || !targetSeats.value.includes(target.value))) ||
    (double.value && (nextTarget.value === '' || target.value === nextTarget.value)) ||
    (hasTile.value && !tile.value) || (hasAmount.value && amount.value === '')) {
    emit('change', null)
    return
  }
  const options: PlayOptions = { conditionsConfirmed: true }
  if (targetSeats.value.length && target.value !== '') {
    options.targets = double.value && nextTarget.value !== '' ? [target.value, nextTarget.value] : [target.value]
  }
  if (props.skillId === '05' && props.snapshot.game) options.targets = [props.snapshot.game.currentSeat]
  if (props.skillId === '40' && choice.value) options.choice = choice.value
  if (hasTile.value) options.tile = tile.value
  if (hasAmount.value && amount.value !== '') options.amount = amount.value
  emit('change', options)
})
</script>

<template>
  <div class="flow play-choices">
    <label v-if="skillId === '40'" class="field">选择技能效果<select v-model="choice">
      <option value="" disabled>请选择</option><option v-for="(name, key) in choices" :key="key" :value="key">{{ name }}</option>
    </select></label>
    <label v-if="targetSeats.length" class="field">{{ double ? '第一名玩家' : '目标玩家' }}<select v-model="target">
      <option value="" disabled>请选择</option><option v-for="entry in targetSeats" :key="entry" :value="entry">{{ playerName(snapshot, entry) }}</option>
    </select></label>
    <label v-if="double" class="field">第二名玩家<select v-model="nextTarget">
      <option value="" disabled>请选择</option><option v-for="entry in targetSeats" :key="entry" :value="entry" :disabled="target === entry">{{ playerName(snapshot, entry) }}</option>
    </select></label>
    <label v-if="hasTile" class="field">指定一种麻将牌<select v-model="tile">
      <option value="" disabled>请选择</option>
      <optgroup v-for="group in tileGroups" :key="group.name" :label="group.name"><option v-for="entry in group.tiles" :key="entry">{{ entry }}</option></optgroup>
    </select></label>
    <label v-if="hasAmount" class="field">更换牌数<select v-model="amount">
      <option value="" disabled>请选择</option><option v-for="entry in 3" :key="entry" :value="entry">{{ entry }} 张</option>
    </select></label>
    <label class="check-field"><input v-model="confirmed" type="checkbox" />我已核对牌桌上的使用时机、目标和线下条件。</label>
  </div>
</template>
