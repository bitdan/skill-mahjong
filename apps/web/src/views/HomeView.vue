<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { useRoomStore } from '../stores/room'

const room = useRoomStore()
</script>

<template>
  <section class="table-hero">
    <img class="tile-art" src="/mahjong-after-dark.webp" alt="" width="1536" height="1024" fetchpriority="high" />
    <div class="hero-copy">
      <h1>技能<span>麻将</span></h1>
      <p>四人围一桌，给实体麻将加一副技能牌。</p>
      <div class="actions hero-actions">
        <RouterLink class="button button-gold" to="/create">＋ 创建房间</RouterLink>
        <RouterLink class="button button-outline-light" to="/join">加入房间 <span aria-hidden="true">↗</span></RouterLink>
      </div>
      <RouterLink v-if="room.identity" class="resume-link" :to="{ name: 'room', params: { code: room.identity.roomCode } }">
        返回房间 {{ room.identity.roomCode }} <span aria-hidden="true">→</span>
      </RouterLink>
    </div>
  </section>

  <section class="home-grid" aria-label="更多玩法">
    <RouterLink class="home-link" to="/local">
      <span aria-hidden="true" class="home-link-icon icon-draw">✦</span>
      <span><strong>单机抽卡</strong><small>随手抽一张，离线也能玩</small></span>
      <span class="home-arrow" aria-hidden="true">↗</span>
    </RouterLink>
    <RouterLink class="home-link" to="/catalog">
      <span aria-hidden="true" class="home-link-icon icon-catalog">▤</span>
      <span><strong>技能图鉴</strong><small>浏览 40 种技能，自定义牌池</small></span>
      <span class="home-arrow" aria-hidden="true">↗</span>
    </RouterLink>
    <RouterLink class="home-link" to="/rules">
      <span aria-hidden="true" class="home-link-icon icon-rules">?</span>
      <span><strong>玩法说明</strong><small>从入座到胡牌</small></span>
      <span class="home-arrow" aria-hidden="true">↗</span>
    </RouterLink>
  </section>
</template>
