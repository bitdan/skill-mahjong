<script setup lang="ts">
import { getCard, getOmen } from '@skill-mahjong/cards'
import { seats, type RoomSnapshot, type Seat } from '@skill-mahjong/shared'
import { computed } from 'vue'
import { seatNames } from '../lib/seats'

const props = defineProps<{ room: RoomSnapshot }>()
const tablePositions = [
  { position: 'self', label: '自己', offset: 0 },
  { position: 'right', label: '右手', offset: 1 },
  { position: 'opposite', label: '对家', offset: 2 },
  { position: 'left', label: '左手', offset: 3 },
] as const
// 座次跟着换座、换防变化：从自己开始按实际顺时针顺序排开。
const order = computed((): Seat[] => props.room.game?.order ?? [...seats])
const omen = computed(() => props.room.game?.omen ? getOmen(props.room.game.omen) : undefined)
const players = computed(() => tablePositions.map(({ position, label, offset }) => {
  const start = order.value.indexOf(props.room.selfSeat)
  const seat = order.value[(start + offset) % seats.length]!
  const game = props.room.game
  // 摆在这个人面前的持续效果（定时炸弹、罚站、禁言等）
  const marks = game?.status === 'finished' ? [] : (game?.effects ?? [])
    .filter((effect) => effect.targets.includes(seat) && effect.targets.length === 1)
    .map((effect) => ({ id: effect.id, name: getCard(effect.skillId)?.name ?? effect.skillId }))
    // 简单模式：手动摆在这个人面前的牌
    .concat((game?.placed ?? []).filter((entry) => entry.seat === seat)
      .map((entry) => ({ id: entry.id, name: getCard(entry.skillId)?.name ?? entry.skillId })))
  const faceUp = position === 'self' ? [] : (game?.revealedHands?.[seat] ?? [])
    .map((card) => getCard(card.skillId)?.name ?? card.skillId)
  return { seat, position, label, marks, faceUp, player: props.room.players.find((player) => player.seat === seat) }
}))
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
        v-for="{ seat, position, label, player, marks, faceUp } in players"
        :key="seat"
        class="seat"
        :class="{ 'seat-current': room.game?.status !== 'finished' && room.game?.currentSeat === seat }"
        :data-position="position"
      >
        <span class="seat-position"><span class="seat-wind">{{ seatNames[seat] }}位</span>{{ label }}</span>
        <strong>{{ player?.nickname ?? '空座' }}</strong>
        <span v-if="seat === room.hostSeat" class="seat-host">房主</span>
        <span v-if="faceUp.length" class="seat-faceup" :aria-label="`明牌：${faceUp.join('、')}`">
          <span v-for="(cardName, index) in faceUp" :key="index">{{ cardName }}</span>
        </span>
        <span v-else-if="room.game && player && position !== 'self'" class="seat-backs" :aria-label="`${player.cardCount} 张技能牌`">
          <span v-for="index in Math.min(player.cardCount, 6)" :key="index" class="seat-back"></span>
        </span>
        <span v-if="marks.length" class="seat-marks">
          <span v-for="mark in marks" :key="mark.id" class="seat-mark">{{ mark.name }}</span>
        </span>
        <span class="seat-meta" :class="{ online: player?.connected }">
          {{ player ? (room.game ? `${player.cardCount} 张 · ` : '') + (player.connected ? '在线' : '离线') : '等待入座' }}
        </span>
      </li>
    </ul>
  </div>
</template>
