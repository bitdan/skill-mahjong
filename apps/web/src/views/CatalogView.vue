<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { defaultSettings } from '@skill-mahjong/shared'
import PoolEditor from '../components/PoolEditor.vue'
import { useLocalStore } from '../stores/local'

const local = useLocalStore()
onMounted(() => local.load())
</script>

<template>
  <section class="flow">
    <div class="page-heading">
      <div><h1>技能图鉴</h1><p>38 种技能，91 张。此处调整的牌池用于单机模式。</p></div>
      <RouterLink class="button button-secondary" to="/local">单机抽卡 <span aria-hidden="true">→</span></RouterLink>
    </div>
    <p v-if="local.saveError" class="notice warning" role="status">{{ local.saveError }}</p>
    <p v-if="local.loading" class="muted">正在读取本地牌池…</p>
    <PoolEditor v-else :model-value="local.pool" :min-cards="defaultSettings.initialCards" @update:model-value="local.setPool" />
  </section>
</template>
