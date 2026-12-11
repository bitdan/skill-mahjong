<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { getCard } from '@skill-mahjong/cards'
import { defaultSettings } from '@skill-mahjong/shared'
import SkillCard from '../components/SkillCard.vue'
import SkillInfo from '../components/SkillInfo.vue'
import ModalDialog from '../components/ModalDialog.vue'
import { poolNames, poolSize } from '../lib/pool'
import { useLocalStore } from '../stores/local'

const local = useLocalStore()
const selected = ref<string>()
const reset = ref(false)
const deck = computed(() => local.save?.deck)
const chosen = computed(() => local.hand.find((card) => card.instanceId === selected.value))
const chosenSkill = computed(() => chosen.value ? getCard(chosen.value.skillId) : undefined)
const newest = computed(() => local.hand.find((card) => card.instanceId === local.save?.lastDrawnId))
const newestSkill = computed(() => newest.value ? getCard(newest.value.skillId) : undefined)
const visibleHand = computed(() => local.hand.flatMap((instance) => {
  if (instance.instanceId === local.save?.lastDrawnId && !local.save.revealed) return []
  const card = getCard(instance.skillId)
  return card ? [{ instance, card }] : []
}))

onMounted(() => local.load())

async function start() {
  await local.start()
  reset.value = false
}
</script>

<template>
  <section class="flow">
    <div class="page-heading">
      <div><h1>单机抽卡</h1><p>在此设备上抽取和管理技能牌。</p></div>
      <RouterLink class="button button-secondary" to="/catalog">调整牌池</RouterLink>
    </div>
    <p v-if="local.saveError" class="notice warning" role="status">{{ local.saveError }}</p>
    <p v-if="local.loading" class="muted">正在读取本地牌堆…</p>
    <div v-else-if="!deck || !local.save" class="draw-table flow">
      <div class="back-tile" aria-hidden="true">技</div>
      <div class="draw-copy">
        <h2>{{ poolNames[local.pool.mode] }}牌池</h2>
        <p>{{ poolSize(local.pool) }} 张，起手 {{ defaultSettings.initialCards }} 张。</p>
        <p v-if="poolSize(local.pool) < defaultSettings.initialCards">请先到图鉴增加牌池数量。</p>
        <button class="button button-gold" type="button" :disabled="poolSize(local.pool) < defaultSettings.initialCards || local.saving" @click="start">洗牌并开始</button>
      </div>
    </div>
    <template v-else>
      <div class="stat-row">
        <div><span>牌堆</span><strong>{{ deck.deck.length }}</strong></div>
        <div><span>弃牌</span><strong>{{ deck.discardPile.length }}</strong></div>
        <div><span>手牌</span><strong>{{ local.hand.length }}/{{ local.handLimit }}</strong></div>
      </div>
      <div class="draw-table">
        <div class="draw-tile">
          <button v-if="newestSkill && !local.save.revealed" type="button" class="back-tile" :disabled="local.saving" aria-label="翻开刚抽到的技能牌" @click="local.reveal">技</button>
          <div v-else-if="newestSkill && newest" class="revealed-tile" :key="newest.instanceId">
            <SkillCard :card="newestSkill" @select="selected = newest.instanceId" />
          </div>
          <div v-else class="back-tile" aria-hidden="true">技</div>
        </div>
        <div class="draw-copy">
          <h2>{{ poolNames[local.save.pool.mode] }}牌堆</h2>
          <p v-if="!local.save.revealed">翻开刚抽到的牌。</p>
          <p v-else-if="local.hand.length > local.handLimit">请从手牌弃掉一张，再继续抽牌。</p>
          <p v-else-if="!deck.deck.length && !deck.discardPile.length">牌已抽完。</p>
          <p v-else-if="!deck.deck.length">下次抽牌时会重新洗入弃牌。</p>
          <p v-else>{{ newestSkill ? `抽到「${newestSkill.name}」` : '从牌堆抽取技能牌。' }}</p>
          <div class="actions">
            <button v-if="!local.save.revealed" class="button button-gold" type="button" :disabled="local.saving" @click="local.reveal">翻开技能</button>
            <button v-else class="button button-gold" type="button" :disabled="!local.canDraw" @click="local.draw">抽一张</button>
            <button class="button button-outline-light" type="button" :disabled="local.saving" @click="reset = true">重新洗牌</button>
          </div>
        </div>
      </div>
      <section class="flow" aria-labelledby="local-hand">
        <h2 id="local-hand">我的手牌</h2>
        <p v-if="!visibleHand.length" class="muted">没有已翻开的手牌。</p>
        <div class="hand-grid">
          <SkillCard v-for="{ instance, card } in visibleHand" :key="instance.instanceId" :card="card" @select="selected = instance.instanceId" />
        </div>
      </section>
    </template>
    <ModalDialog v-if="chosenSkill && chosen" :title="chosenSkill.name" @dismiss="selected = undefined">
      <SkillInfo :card="chosenSkill" />
      <button type="button" class="button button-danger" :disabled="local.saving" @click="local.discard(chosen.instanceId); selected = undefined">弃掉这张牌</button>
    </ModalDialog>
    <ModalDialog v-if="reset" title="重新洗牌" @dismiss="reset = false">
      <p>当前手牌和弃牌将清空，用{{ poolNames[local.pool.mode] }}牌池重新发牌。</p>
      <p v-if="poolSize(local.pool) < defaultSettings.initialCards" class="notice warning">请先到图鉴增加牌池数量。</p>
      <button class="button button-primary" type="button" :disabled="poolSize(local.pool) < defaultSettings.initialCards || local.saving" @click="start">确认洗牌</button>
    </ModalDialog>
  </section>
</template>
