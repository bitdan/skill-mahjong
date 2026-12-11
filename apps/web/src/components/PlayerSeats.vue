<script setup lang="ts">
import { seats, type RoomSnapshot } from '@skill-mahjong/shared'
import { computed } from 'vue'
import { seatNames } from '../lib/seats'

const props = defineProps<{ room: RoomSnapshot }>()
const tablePositions = [
  { position: 'self', label: '自己', offset: 0 },
  { position: 'right', label: '右手', offset: 1 },
  { position: 'opposite', label: '对家', offset: 2 },
  { position: 'left', label: '左手', offset: 3 },
] as const
const players = computed(() => tablePositions.map(({ position, label, offset }) => {
  const seat = seats[(props.room.selfSeat + offset) % seats.length]!
  return { seat, position, label, player: props.room.players.find((player) => player.seat === seat) }
}))
</script>

<template>
  <div class="seat-table">
    <ul class="seats" aria-label="牌桌座位，自己的位置在下方">
      <li class="table-center" aria-hidden="true">
        <template v-if="room.game">
          <span class="pile"><span class="pile-back"></span>牌堆 {{ room.game.deckCount }}</span>
          <span class="pile"><span class="pile-discard"></span>弃牌 {{ room.game.discardCount }}</span>
        </template>
        <span v-else class="table-code"><small>房号</small>{{ room.code }}</span>
      </li>
      <li
        v-for="{ seat, position, label, player } in players"
        :key="seat"
        class="seat"
        :class="{ 'seat-current': room.game?.status !== 'finished' && room.game?.currentSeat === seat }"
        :data-position="position"
      >
        <span class="seat-position"><span class="seat-wind">{{ seatNames[seat] }}位</span>{{ label }}</span>
        <strong>{{ player?.nickname ?? '空座' }}</strong>
        <span v-if="seat === room.hostSeat" class="seat-host">房主</span>
        <span v-if="room.game && player && position !== 'self'" class="seat-backs" :aria-label="`${player.cardCount} 张技能牌`">
          <span v-for="index in Math.min(player.cardCount, 6)" :key="index" class="seat-back"></span>
        </span>
        <span class="seat-meta" :class="{ online: player?.connected }">
          {{ player ? (room.game ? `${player.cardCount} 张 · ` : '') + (player.connected ? '在线' : '离线') : '等待入座' }}
        </span>
      </li>
    </ul>
  </div>
</template>
