<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { defaultSettings } from '@skill-mahjong/shared'
import PoolEditor from '../components/PoolEditor.vue'
import { usePoolStore } from '../stores/pool'
import { poolNames, poolSize } from '../lib/pool'

const local = usePoolStore()
onMounted(() => local.load())
</script>

<template>
  <section class="flow">
    <div class="page-heading">
      <div><h1>技能图鉴</h1><p>这里调好的牌池会自动保存在本机，你开房时直接使用（当前：{{ poolNames[local.pool.mode] }} {{ poolSize(local.pool) }} 张）。</p></div>
      <RouterLink class="button button-secondary" to="/create">用这个牌池开桌 <span aria-hidden="true">→</span></RouterLink>
    </div>
    <p v-if="local.saveError" class="notice warning" role="status">{{ local.saveError }}</p>
    <p v-if="local.loading" class="muted">正在读取本地牌池…</p>
    <PoolEditor v-else :model-value="local.pool" :min-cards="defaultSettings.initialCards" @update:model-value="local.setPool" />
  </section>
</template>
