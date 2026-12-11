<script setup lang="ts">
import { computed, ref } from 'vue'
import QrcodeVue from 'qrcode.vue'
import type { RoomSnapshot } from '@skill-mahjong/shared'
import { useRoomStore } from '../stores/room'
import { inviteUrl, shareInvite } from '../lib/invite'
import RoomSettingsChips from './RoomSettingsChips.vue'

const props = defineProps<{ snapshot: RoomSnapshot }>()
const room = useRoomStore()
const invite = computed(() => inviteUrl(props.snapshot.code))
const isHost = computed(() => props.snapshot.selfSeat === props.snapshot.hostSeat)
const missing = computed(() => 4 - props.snapshot.players.length)
const shared = ref('')

async function share() {
  shared.value = await shareInvite(props.snapshot.code)
}
</script>

<template>
  <div class="lobby-grid">
    <section class="panel flow">
      <h2>玩法</h2>
      <RoomSettingsChips :snapshot="snapshot" />
      <p class="muted">{{ isHost ? '点标签可以修改，全桌同步。' : '房主可以修改这些设置。' }} App 只负责发牌、摸牌和公开出牌，规则大家线下判断。</p>
      <button v-if="isHost" type="button" class="button button-primary start-button" :disabled="!room.canSend || missing > 0" @click="room.send({ type: 'start' })">
        {{ missing > 0 ? `还差 ${missing} 人 · 开局` : '开局发牌' }}
      </button>
      <p v-else class="muted">{{ missing > 0 ? `等待玩家入座（${snapshot.players.length}/4）` : '等待房主开局' }}</p>
    </section>
    <section v-if="missing > 0" class="panel flow invite-panel">
      <h2>邀请玩家</h2>
      <div class="invite-qr" role="img" :aria-label="'加入房间 ' + snapshot.code + ' 的二维码'">
        <QrcodeVue :value="invite" :size="132" :margin="4" level="M" />
      </div>
      <input id="invite-url" class="visually-hidden" type="url" :value="invite" readonly aria-label="邀请链接" />
      <button type="button" class="button button-secondary" @click="share">{{ shared || '分享邀请' }}</button>
    </section>
  </div>
</template>
