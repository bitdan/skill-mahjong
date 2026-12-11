<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { cards, type SkillDefinition } from '@skill-mahjong/cards'
import type { PoolConfig } from '@skill-mahjong/shared'
import { configuredCopies, editablePool, poolNames, poolSize } from '../lib/pool'
import { cardClass, cardClasses, cardScope, cardScopes } from '../lib/cards'
import SkillCard from './SkillCard.vue'
import SkillInfo from './SkillInfo.vue'
import ModalDialog from './ModalDialog.vue'

const pool = defineModel<PoolConfig>({ required: true })
const props = defineProps<{ minCards: number, readOnly?: boolean }>()
const query = ref('')
const category = ref('')
const rarity = ref('')
const scope = ref('')
const selected = ref<SkillDefinition>()
const categories = cardClasses.filter((entry) => cards.some((card) => cardClass(card) === entry))
const rarities = [...new Set(cards.map((card) => card.rarity))]
const visible = computed(() => cards.filter((card) => {
  const search = query.value.trim()
  return (!category.value || category.value === cardClass(card)) &&
    (!scope.value || scope.value === cardScope(card)) &&
    (!rarity.value || rarity.value === card.rarity) &&
    (!search || `${card.id} ${card.name} ${card.timing} ${card.description}`.includes(search))
}))

function chooseMode(mode: PoolConfig['mode']) {
  pool.value = mode === 'custom' ? editablePool(pool.value) : { mode }
}

function setCopies(id: string, amount: number) {
  if (!Number.isInteger(amount) || amount < 0 || amount > 20) return
  const next = editablePool(pool.value)
  pool.value = { mode: 'custom', copies: { ...next.copies, [id]: amount } }
}

watch(() => props.readOnly, () => { selected.value = undefined })
</script>

<template>
  <div class="flow pool-editor">
    <div class="pool-bar">
      <div v-if="!readOnly" class="segmented" role="group" aria-label="牌池预设">
        <button v-for="(label, mode) in poolNames" :key="mode" type="button" :aria-pressed="pool.mode === mode" @click="chooseMode(mode)">
          {{ label }}
        </button>
      </div>
      <strong>{{ poolNames[pool.mode] }} · {{ poolSize(pool) }} 张</strong>
    </div>
    <p v-if="poolSize(pool) < minCards" class="notice warning" role="status">牌池中至少需要 {{ minCards }} 张牌。</p>
    <div class="filters">
      <label class="field">搜索技能<input v-model="query" type="search" placeholder="名称、编号或效果" /></label>
      <label class="field">类别<select v-model="category">
        <option value="">全部类别</option><option v-for="entry in categories" :key="entry">{{ entry }}</option>
      </select></label>
      <label class="field">范围<select v-model="scope">
        <option value="">全部范围</option><option v-for="entry in cardScopes" :key="entry">{{ entry }}</option>
      </select></label>
      <label class="field">品质<select v-model="rarity">
        <option value="">全部品质</option><option v-for="entry in rarities" :key="entry">{{ entry }}</option>
      </select></label>
    </div>
    <p v-if="!visible.length" class="muted">没有符合筛选条件的技能。</p>
    <div class="catalog-grid">
      <article v-for="card in visible" :key="card.id" class="catalog-entry">
        <SkillCard :card="card" @select="selected = card" />
        <div v-if="!readOnly && pool.mode === 'custom'" class="copy-controls">
          <button type="button" :aria-label="'减少' + card.name" :disabled="configuredCopies(pool, card.id) === 0" @click="setCopies(card.id, configuredCopies(pool, card.id) - 1)">−</button>
          <output :aria-label="card.name + '数量'">{{ configuredCopies(pool, card.id) }}</output>
          <button type="button" :aria-label="'增加' + card.name" :disabled="configuredCopies(pool, card.id) >= 20" @click="setCopies(card.id, configuredCopies(pool, card.id) + 1)">＋</button>
        </div>
        <p v-else class="copy-caption">{{ configuredCopies(pool, card.id) }} 张</p>
      </article>
    </div>
    <button v-if="!readOnly && pool.mode !== 'classic'" class="button button-secondary" type="button" @click="chooseMode('classic')">恢复经典牌池</button>
    <ModalDialog v-if="selected" :title="selected.name" @dismiss="selected = undefined">
      <SkillInfo :card="selected" />
      <button v-if="!readOnly && pool.mode === 'custom'" type="button" class="button button-secondary" :disabled="configuredCopies(pool, selected.id) === 0" @click="setCopies(selected.id, 0)">
        从牌池禁用
      </button>
    </ModalDialog>
  </div>
</template>
