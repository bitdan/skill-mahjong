<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { createRoomSchema, defaultSettings, seats, type Seat } from '@skill-mahjong/shared'
import { usePoolStore } from '../stores/pool'
import { poolSize } from '../lib/pool'
import { seatNames } from '../lib/seats'
import { useRoomStore } from '../stores/room'

const props = defineProps<{ create: boolean }>()
const route = useRoute()
const router = useRouter()
const room = useRoomStore()
const pools = usePoolStore()
void pools.load()
const code = ref('')
const nickname = ref('')
const seat = ref<Seat | ''>('')
const validation = ref('')
const normalizedCode = computed(() => code.value.trim().toUpperCase())
const canResume = computed(() => !props.create && normalizedCode.value && room.hasIdentity(normalizedCode.value))

watch(() => [props.create, route.params.code], () => {
  code.value = typeof route.params.code === 'string' ? route.params.code.toUpperCase() : ''
  validation.value = ''
  room.error = ''
}, { immediate: true })

async function submit() {
  validation.value = ''
  if (!props.create && !/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/.test(normalizedCode.value)) {
    validation.value = '请输入 8 位有效的房间号。'
    return
  }
  if (canResume.value) {
    await router.push({ name: 'room', params: { code: normalizedCode.value } })
    return
  }
  const input = createRoomSchema.safeParse({ nickname: nickname.value, ...(seat.value === '' ? {} : { seat: seat.value }) })
  if (!input.success) {
    validation.value = '请填写 1 至 20 个字符的有效昵称。'
    return
  }
  // 开房时带上图鉴里保存的牌池；牌池不够发起手牌就退回经典牌池
  await pools.load()
  const pool = poolSize(pools.pool) >= defaultSettings.initialCards * 4 ? pools.pool : defaultSettings.pool
  const settings = props.create ? { ...defaultSettings, pool } : undefined
  const joined = await room.enter(input.data.nickname, props.create ? '' : normalizedCode.value, settings, input.data.seat)
  if (joined) await router.push({ name: 'room', params: { code: joined } })
}
</script>

<template>
  <section class="entry-panel panel flow">
    <div class="page-heading">
      <div>
        <h1>{{ create ? '创建房间' : '加入房间' }}</h1>
        <p>{{ create ? '建好房间后，邀请另外三位玩家入座。' : '输入桌上的房间号，选择你的座位。' }}</p>
      </div>
    </div>
    <form class="flow" @submit.prevent="submit">
      <label v-if="!create" class="field">房间号<input v-model="code" class="room-input" maxlength="8" autocapitalize="characters" spellcheck="false" placeholder="8 位房间号" required /></label>
      <template v-if="!canResume">
        <label class="field">昵称<input v-model="nickname" maxlength="20" autocomplete="nickname" placeholder="在牌桌上显示的名字" required /></label>
        <label class="field">座位<select v-model="seat">
          <option value="">自动入座</option>
          <option v-for="entry in seats" :key="entry" :value="entry">{{ seatNames[entry] }}位</option>
        </select></label>
      </template>
      <p v-if="validation || room.error" class="notice warning" role="alert">{{ validation || room.error }}</p>
      <div class="actions">
        <button class="button button-primary" type="submit" :disabled="!room.network || room.busy">{{ room.busy ? '正在连接…' : canResume ? '返回原座位' : create ? '创建房间' : '加入房间' }}</button>
        <RouterLink class="button button-secondary" :to="create ? '/join' : '/create'">{{ create ? '加入其他房间' : '创建新房间' }}</RouterLink>
      </div>
    </form>
  </section>
</template>
