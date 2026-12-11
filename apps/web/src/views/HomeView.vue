<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { getCard } from '@skill-mahjong/cards'
import { useRoomStore } from '../stores/room'
import SkillCard from '../components/SkillCard.vue'

const room = useRoomStore()
const fan = ['01', '37', '18'].map((id) => getCard(id)).filter((card) => card !== undefined)
</script>

<template>
  <section class="table-hero">
    <div class="hero-fan" aria-hidden="true" inert>
      <div v-for="card in fan" :key="card.id" class="fan-card"><SkillCard :card="card" /></div>
    </div>
    <div class="hero-copy">
      <h1>技能<span>麻将</span></h1>
      <p>实体麻将照常打，再加一副整蛊技能牌。</p>
      <div class="actions hero-actions">
        <RouterLink class="button button-primary" to="/create">开桌</RouterLink>
        <RouterLink class="button button-outline-light" to="/join">输入房号入座</RouterLink>
      </div>
      <RouterLink v-if="room.identity" class="resume-link" :to="{ name: 'room', params: { code: room.identity.roomCode } }">
        返回房间 {{ room.identity.roomCode }} <span aria-hidden="true">→</span>
      </RouterLink>
    </div>
  </section>

  <section class="home-grid" aria-label="更多玩法">
    <RouterLink class="home-link" to="/local">
      <span aria-hidden="true" class="home-link-icon icon-draw">抽</span>
      <span><strong>单机抽卡</strong><small>随手抽一张，离线也能玩</small></span>
      <span class="home-arrow" aria-hidden="true">↗</span>
    </RouterLink>
    <RouterLink class="home-link" to="/catalog">
      <span aria-hidden="true" class="home-link-icon icon-catalog">鉴</span>
      <span><strong>技能图鉴</strong><small>浏览全部技能，自定义牌池</small></span>
      <span class="home-arrow" aria-hidden="true">↗</span>
    </RouterLink>
    <RouterLink class="home-link" to="/rules">
      <span aria-hidden="true" class="home-link-icon icon-rules">规</span>
      <span><strong>玩法说明</strong><small>从入座到胡牌</small></span>
      <span class="home-arrow" aria-hidden="true">↗</span>
    </RouterLink>
  </section>
</template>
