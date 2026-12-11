<script setup lang="ts">
import { getCard, getOmen } from '@skill-mahjong/cards'
import { seats, type RoomSnapshot, type Seat } from '@skill-mahjong/shared'
import { computed, ref } from 'vue'
import { seatNames } from '../lib/seats'
import { shareInvite } from '../lib/invite'
import { useRoomStore } from '../stores/room'
import ModalDialog from './ModalDialog.vue'

const props = defineProps<{ room: RoomSnapshot }>()
const tablePositions = [
  { position: 'self', label: '自己', offset: 0 },
  { position: 'right', label: '右手', offset: 1 },
  { position: 'opposite', label: '对家', offset: 2 },
  { position: 'left', label: '左手', offset: 3 },
] as const
const omen = computed(() => props.room.game?.omen ? getOmen(props.room.game.omen) : undefined)
const players = computed(() => tablePositions.map(({ position, label, offset }) => {
  // 从自己开始按顺时针排开
  const seat = seats[(props.room.selfSeat + offset) % seats.length]!
  // 摆在这个人面前的牌（定时炸弹、禁言令等）
  const marks = (props.room.game?.placed ?? []).filter((entry) => entry.seat === seat)
    .map((entry) => ({ id: entry.id, name: getCard(entry.skillId)?.name ?? entry.skillId }))
  return { seat, position, label, marks, player: props.room.players.find((player) => player.seat === seat) }
}))

// 点座位：房主可以对别人「设为房主」「请离座位」；空位可以分享邀请
const store = useRoomStore()
const isHost = computed(() => props.room.selfSeat === props.room.hostSeat)
const menuSeat = ref<Seat>()
const menuPlayer = computed(() => props.room.players.find((player) => player.seat === menuSeat.value))
const shared = ref('')
const kicking = ref(false)

function actionable(seat: Seat, occupied: boolean) {
  return !occupied || (isHost.value && seat !== props.room.selfSeat)
}

function openMenu(seat: Seat, occupied: boolean) {
  if (!actionable(seat, occupied)) return
  shared.value = ''
  kicking.value = false
  store.error = ''
  menuSeat.value = seat
}

async function share() {
  shared.value = await shareInvite(props.room.code)
}

async function act(action: 'transferHost' | 'kick') {
  if (menuSeat.value === undefined) return
  if (await store.send({ type: action, seat: menuSeat.value })) menuSeat.value = undefined
}

</script>

<template>
  <div class="seat-table">
    <ul class="seats" aria-label="牌桌座位，自己的位置在下方">
      <li class="table-center" aria-hidden="true">
        <template v-if="room.game">
          <span class="pile"><span class="pile-back"></span>牌堆 {{ room.game.deckCount }}</span>
          <span v-if="omen" class="table-omen"><small>天象</small>{{ omen.name }}</span>
          <span class="pile"><span class="pile-discard"></span>弃牌 {{ room.game.discardCount }}</span>
        </template>
        <span v-else class="table-code"><small>房号</small>{{ room.code }}</span>
      </li>
      <li
        v-for="{ seat, position, label, player, marks } in players"
        :key="seat"
        class="seat"
        :class="{ 'seat-empty': !player, 'seat-actionable': actionable(seat, !!player) }"
        :data-position="position"
        :role="actionable(seat, !!player) ? 'button' : undefined"
        :tabindex="actionable(seat, !!player) ? 0 : undefined"
        @click="openMenu(seat, !!player)"
        @keydown.enter="openMenu(seat, !!player)"
      >
        <span class="seat-position"><span class="seat-wind">{{ seatNames[seat] }}位</span>{{ label }}</span>
        <strong>{{ player?.nickname ?? '＋ 空位' }}</strong>
        <span v-if="seat === room.hostSeat" class="seat-host">房主</span>
        <span v-if="room.game && player && position !== 'self'" class="seat-backs" :aria-label="`${player.cardCount} 张技能牌`">
          <span v-for="index in Math.min(player.cardCount, 6)" :key="index" class="seat-back"></span>
        </span>
        <span v-if="marks.length" class="seat-marks">
          <span v-for="mark in marks" :key="mark.id" class="seat-mark">{{ mark.name }}</span>
        </span>
        <span class="seat-meta" :class="{ online: player?.connected }">
          {{ player ? (room.game ? `${player.cardCount} 张 · ` : '') + (player.connected ? '在线' : '离线') : '点击邀请' }}
        </span>
      </li>
    </ul>
    <ModalDialog v-if="menuSeat !== undefined" :title="menuPlayer ? `${menuPlayer.nickname}（${seatNames[menuSeat]}位）` : `${seatNames[menuSeat]}位空着`" @dismiss="menuSeat = undefined">
      <template v-if="menuPlayer">
        <div v-if="!kicking" class="flow">
          <button type="button" class="button button-secondary" :disabled="!store.canSend" @click="act('transferHost')">设为房主</button>
          <button type="button" class="button button-danger" :disabled="!store.canSend" @click="kicking = true">请离座位</button>
        </div>
        <div v-else class="flow">
          <p>请离后这个座位空出来，{{ room.game ? '他手里的技能牌进入弃牌堆，' : '' }}他的设备会退出房间。新人可以用邀请链接坐进来{{ room.game ? '，并重新领起手牌' : '' }}。</p>
          <button type="button" class="button button-danger" :disabled="!store.canSend" @click="act('kick')">确认请离</button>
          <button type="button" class="button button-secondary" @click="kicking = false">取消</button>
        </div>
      </template>
      <div v-else class="flow">
        <p>把邀请发给朋友，他打开后就能坐进这个空位{{ room.game ? '，并领到起手技能牌' : '' }}。</p>
        <button type="button" class="button button-primary" @click="share">{{ shared || '分享邀请' }}</button>
      </div>
      <p v-if="store.error" class="notice warning" role="alert">{{ store.error }}</p>
    </ModalDialog>
  </div>
</template>
