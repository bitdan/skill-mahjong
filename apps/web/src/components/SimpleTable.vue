<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { getCard, getOmen } from '@skill-mahjong/cards'
import { seats, type GameView, type RoomSnapshot, type Seat } from '@skill-mahjong/shared'
import { playerName } from '../lib/seats'
import { useRoomStore } from '../stores/room'
import ModalDialog from './ModalDialog.vue'
import RoomSettingsChips from './RoomSettingsChips.vue'
import SkillCard from './SkillCard.vue'
import SkillInfo from './SkillInfo.vue'

// 简单模式：只发牌、摸牌、公开出牌、交换手牌。规则由大家线下判断。
const props = defineProps<{ snapshot: RoomSnapshot, game: GameView }>()
const room = useRoomStore()
const self = computed(() => props.snapshot.selfSeat)
const host = computed(() => self.value === props.snapshot.hostSeat)
const name = (seat: Seat) => playerName(props.snapshot, seat)
const others = computed(() => seats.filter((seat) => seat !== self.value))
const omen = computed(() => props.game.omen ? getOmen(props.game.omen) : undefined)
// 先显示结果：正在打出、交出、弃掉、摆出的牌立刻从手里拿掉；摸牌、抽牌先放一张背面占位
const leaving = computed(() => {
  const action = room.pending
  return action && 'cardInstanceId' in action ? action.cardInstanceId : undefined
})
const incoming = computed(() => room.pending?.type === 'draw' || room.pending?.type === 'take')
const hand = computed(() => props.game.hand.flatMap((instance) => {
  if (instance.instanceId === leaving.value) return []
  const info = getCard(instance.skillId)
  return info ? [{ instance, info }] : []
}))
const logs = computed(() => [...props.game.logs].reverse())
const placed = computed(() => props.game.placed.flatMap((entry) => {
  const info = getCard(entry.skillId)
  return info ? [{ ...entry, info }] : []
}))

const selection = ref<string>()
const selected = computed(() => hand.value.find((entry) => entry.instance.instanceId === selection.value))
// 打出时的目标、摆放/交给的对象
const target = ref<Seat | ''>('')
const recipient = ref<Seat | ''>('')
const taking = ref(false)
const restarting = ref(false)

// 有人打出牌时，全桌弹出这张牌，几秒后自动收起
const shown = ref<GameView['lastShown']>(null)
let hideTimer: number | undefined
watch(() => props.game.lastShown?.id, (id, previous) => {
  if (!id || id === previous || !props.game.lastShown) return
  shown.value = props.game.lastShown
  window.clearTimeout(hideTimer)
  hideTimer = window.setTimeout(() => { shown.value = null }, 6000)
})
onUnmounted(() => window.clearTimeout(hideTimer))
const shownCard = computed(() => shown.value ? getCard(shown.value.skillId) : undefined)
const shownText = computed(() => {
  const entry = shown.value
  if (!entry) return ''
  const who = entry.seat === self.value ? '你' : name(entry.seat)
  const aim = entry.target === null || entry.target === entry.seat ? '' : ` → ${entry.target === self.value ? '你' : name(entry.target)}`
  return `${who}打出${aim}`
})

function open(instanceId: string) {
  selection.value = instanceId
  target.value = ''
  recipient.value = ''
  room.error = ''
}

// 点了就关窗口、先显示结果，不等服务器；失败时手牌恢复原样，并在手牌上方提示
function act(action: Parameters<typeof room.send>[0]) {
  selection.value = undefined
  void room.send(action)
}

function show() {
  if (!selected.value) return
  act({ type: 'show', cardInstanceId: selected.value.instance.instanceId, ...(target.value === '' ? {} : { target: target.value }) })
}

function place() {
  if (!selected.value || recipient.value === '') return
  act({ type: 'place', cardInstanceId: selected.value.instance.instanceId, seat: recipient.value })
}

function give() {
  if (!selected.value || recipient.value === '' || recipient.value === self.value) return
  act({ type: 'give', cardInstanceId: selected.value.instance.instanceId, seat: recipient.value })
}

function take(seat: Seat) {
  taking.value = false
  void room.send({ type: 'take', seat })
}

async function restart() {
  if (await room.send({ type: 'restart' })) restarting.value = false
}
</script>

<template>
  <div class="flow">
    <section v-if="shown && shownCard" class="panel shown-card" aria-live="polite">
      <SkillCard :card="shownCard" />
      <div>
        <span>{{ shownText }}</span>
        <h2>「{{ shownCard.name }}」</h2>
        <p>{{ shownCard.description }}</p>
      </div>
    </section>

    <section v-if="omen" class="omen-strip" aria-label="本局天象">
      <span class="omen-seal" aria-hidden="true">{{ omen.name.slice(0, 1) }}</span>
      <div><strong>天象 · {{ omen.name }}</strong><span>{{ omen.summary }}</span></div>
    </section>

    <section class="draw-table simple-deck">
      <div class="back-tile" aria-hidden="true">技</div>
      <div class="draw-copy">
        <h2>技能牌堆</h2>
        <p>剩 {{ game.deckCount }} 张 · 弃牌 {{ game.discardCount }} 张</p>
        <div class="actions">
          <button type="button" class="button button-gold" :disabled="!room.canSend || !game.deckCount" @click="room.send({ type: 'draw' })">摸一张</button>
          <button type="button" class="button button-outline-light" :disabled="!room.canSend" @click="taking = true">抽别人的牌</button>
        </div>
      </div>
    </section>

    <section class="flow" aria-labelledby="simple-hand">
      <h2 id="simple-hand">我的技能牌 <span class="muted">{{ hand.length + (incoming ? 1 : 0) }} 张</span></h2>
      <p v-if="room.error && !selected && !taking && !restarting" class="notice warning" role="alert">{{ room.error }}</p>
      <p v-if="!hand.length && !incoming" class="muted">手中没有技能牌，点「摸一张」。</p>
      <div class="hand-grid">
        <SkillCard v-for="{ instance, info } in hand" :key="instance.instanceId" :card="info" @select="open(instance.instanceId)" />
        <div v-if="incoming" class="card-incoming" aria-label="正在摸牌">技</div>
      </div>
    </section>

    <section v-if="placed.length" class="panel flow" aria-labelledby="placed-title">
      <h2 id="placed-title">摆在桌上的牌</h2>
      <ul class="record-list">
        <li v-for="entry in placed" :key="entry.id">
          <strong>{{ entry.info.name }} · {{ entry.seat === self ? '你' : name(entry.seat) }}面前</strong>
          <span>{{ entry.info.summary }}</span>
          <button type="button" class="button button-secondary" :disabled="!room.canSend" @click="room.send({ type: 'unplace', placedId: entry.id })">收走</button>
        </li>
      </ul>
    </section>

    <section v-if="host" class="panel flow">
      <h2>房主操作</h2>
      <RoomSettingsChips :snapshot="snapshot" />
      <p class="muted">改设置从下一局开始生效。</p>
      <button type="button" class="button button-danger" :disabled="!room.canSend" @click="restarting = true">重新洗牌，开新一局</button>
    </section>

    <section class="panel flow" aria-labelledby="simple-logs">
      <h2 id="simple-logs">公开记录</h2>
      <p v-if="!logs.length" class="muted">暂无记录。</p>
      <ol v-else class="record-list record-scroll">
        <li v-for="entry in logs" :key="entry.id"><span>{{ entry.text }}</span></li>
      </ol>
    </section>

    <ModalDialog v-if="selected" :title="selected.info.name" @dismiss="selection = undefined">
      <SkillInfo :card="selected.info" />
      <label class="field">目标（可不选）<select v-model="target">
        <option value="">不指定</option>
        <option v-for="seat in seats" :key="seat" :value="seat">{{ seat === self ? '自己' : name(seat) }}</option>
      </select></label>
      <button type="button" class="button button-primary" :disabled="!room.canSend" @click="show">公开打出</button>
      <details class="simple-more">
        <summary>摆到面前 / 交给别人</summary>
        <label class="field">对象<select v-model="recipient">
          <option value="" disabled>请选择</option>
          <option v-for="seat in seats" :key="seat" :value="seat">{{ seat === self ? '自己' : name(seat) }}</option>
        </select></label>
        <div class="actions">
          <button type="button" class="button button-secondary" :disabled="!room.canSend || recipient === ''" @click="place">摆到 TA 面前</button>
          <button type="button" class="button button-secondary" :disabled="!room.canSend || recipient === '' || recipient === self" @click="give">交给 TA</button>
        </div>
      </details>
      <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
      <button type="button" class="button button-danger" :disabled="!room.canSend" @click="act({ type: 'discard', cardInstanceId: selected.instance.instanceId })">弃掉</button>
    </ModalDialog>

    <ModalDialog v-if="taking" title="从谁手里随机抽一张？" @dismiss="taking = false">
      <div class="actions">
        <button v-for="seat in others" :key="seat" type="button" class="button button-secondary" :disabled="!room.canSend" @click="take(seat)">{{ name(seat) }}（{{ snapshot.players.find((player) => player.seat === seat)?.cardCount ?? 0 }} 张）</button>
      </div>
      <p v-if="room.error" class="notice warning" role="alert">{{ room.error }}</p>
    </ModalDialog>

    <ModalDialog v-if="restarting" title="开新一局" @dismiss="restarting = false">
      <p>所有人的技能牌和桌上的牌都会清空，整副牌重新洗好后每人发 {{ snapshot.settings.initialCards }} 张。</p>
      <button type="button" class="button button-primary" :disabled="!room.canSend" @click="restart">确认开新一局</button>
    </ModalDialog>
  </div>
</template>
