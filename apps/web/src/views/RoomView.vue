<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import ModalDialog from '../components/ModalDialog.vue'
import PlayerSeats from '../components/PlayerSeats.vue'
import RoomLobby from '../components/RoomLobby.vue'
import SimpleTable from '../components/SimpleTable.vue'
import { useRoomStore } from '../stores/room'

const route = useRoute()
const router = useRouter()
const room = useRoomStore()
const leaving = ref(false)
const dissolving = ref(false)
const isHost = computed(() => !!current.value && current.value.selfSeat === current.value.hostSeat)
const removal = computed(() => room.removal?.code === code.value ? room.removal : undefined)
const code = computed(() => String(route.params.code ?? '').toUpperCase())
const hasSeat = computed(() => room.identity?.roomCode === code.value)
const current = computed(() => hasSeat.value && room.snapshot?.code === code.value ? room.snapshot : undefined)
const linkLabels = { idle: '准备连接', connecting: '连接中', syncing: '同步中', connected: '已连接', disconnected: '已断开', invalid: '凭证已失效' } as const

watch(code, (target) => {
  if (room.hasIdentity(target)) room.open(target)
  else room.suspend()
}, { immediate: true })
onUnmounted(() => room.suspend())

async function leave() {
  if (await room.leaveRoom()) await router.push('/')
}

async function dissolve() {
  if (await room.dissolve()) await router.push('/')
}

async function rejoin() {
  room.depart()
  await router.replace({ name: 'join', params: { code: code.value } })
}
</script>

<template>
  <section class="flow">
    <div class="page-heading">
      <div>
        <h1>{{ current?.game ? '技能牌桌' : '房间大厅' }}</h1>
        <p>房间号 <strong class="room-code">{{ code }}</strong></p>
      </div>
      <span v-if="hasSeat" role="status" class="connection" :class="{ 'connection-live': room.link === 'connected' }">{{ room.network ? linkLabels[room.link] : '设备离线' }}</span>
    </div>
    <div v-if="removal" class="panel flow">
      <p class="notice warning" role="alert">{{ removal.message }}</p>
      <RouterLink v-if="removal.reason !== 'closed'" class="button button-primary" :to="{ name: 'join', params: { code } }">重新加入这个房间</RouterLink>
      <RouterLink class="button button-secondary" to="/">返回首页</RouterLink>
    </div>
    <div v-else-if="!hasSeat" class="panel flow">
      <p>请加入房间并选定一个座位。</p>
      <RouterLink class="button button-primary" :to="{ name: 'join', params: { code } }">加入这个房间</RouterLink>
    </div>
    <template v-else>
      <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
      <div v-if="room.link === 'invalid'" class="notice notice-actions">
        <button type="button" class="button button-secondary" @click="rejoin">重新加入</button>
      </div>
      <div v-else-if="room.link === 'disconnected'" class="notice notice-actions">
        <span>连接恢复后会重新同步房间。</span>
        <button type="button" class="text-button" :disabled="!room.network" @click="room.connect">立即重试</button>
      </div>
      <p v-if="!current && room.link !== 'invalid'" class="muted">{{ room.network ? '等待房间状态…' : '请联网恢复房间。' }}</p>
      <template v-if="current">
        <PlayerSeats :room="current" />
        <RoomLobby v-if="!current.game" :snapshot="current" />
        <SimpleTable v-else :key="current.game.id" :snapshot="current" :game="current.game" />
      </template>
      <div class="actions">
        <RouterLink class="button button-secondary" to="/">返回首页</RouterLink>
        <button type="button" class="text-button leave" :disabled="!room.canSend" @click="room.error = ''; leaving = true">离开房间</button>
        <button v-if="isHost" type="button" class="text-button leave" :disabled="!room.canSend" @click="room.error = ''; dissolving = true">解散房间</button>
      </div>
    </template>
    <ModalDialog v-if="leaving" title="离开房间" @dismiss="leaving = false">
      <p>离开后你的座位会空出来，{{ current?.game ? '手里的技能牌进入弃牌堆，' : '' }}别人可以坐进来。{{ isHost ? '房主会转给下一位玩家。' : '' }}只是暂时走开的话不用点，关掉页面再回来会自动回到座位。</p>
      <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
      <div class="actions">
        <button type="button" class="button button-danger" :disabled="!room.canSend" @click="leave">确认离开</button>
        <button type="button" class="button button-secondary" @click="leaving = false">留下</button>
      </div>
    </ModalDialog>
    <ModalDialog v-if="dissolving" title="解散房间" @dismiss="dissolving = false">
      <p>解散后房间立即关闭，所有人都会退出，房号不能再进入。</p>
      <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
      <div class="actions">
        <button type="button" class="button button-danger" :disabled="!room.canSend" @click="dissolve">确认解散</button>
        <button type="button" class="button button-secondary" @click="dissolving = false">取消</button>
      </div>
    </ModalDialog>
  </section>
</template>
