<script setup lang="ts">
import type { SkillDefinition } from '@skill-mahjong/cards'
import { cardClass, cardScope, rarityStyles, typeNames } from '../lib/cards'

defineProps<{ card: SkillDefinition }>()
</script>

<template>
  <div class="skill-info">
    <div class="skill-banner" :data-rarity="rarityStyles[card.rarity]">
      <span class="detail-glyph" aria-hidden="true">{{ cardClass(card) }}</span>
      <div>
        <p class="card-meta">{{ card.id }} · {{ cardClass(card) }} · {{ { 自: '自身', 单: '单体', 全: '全场' }[cardScope(card)] }} · {{ card.rarity }}</p>
        <p>{{ card.description }}</p>
      </div>
    </div>
    <dl class="details">
      <dt>类型</dt><dd>{{ typeNames[card.type] }}</dd>
      <dt>使用时机</dt><dd>{{ card.timing }}</dd>
      <dt>目标</dt><dd>{{ card.target }}</dd>
      <dt>经典数量</dt><dd>{{ card.copies }} 张</dd>
      <template v-if="card.duration"><dt>持续时间</dt><dd>{{ card.duration }}</dd></template>
      <dt>限制与反制</dt><dd>{{ card.counterRules }}</dd>
    </dl>
  </div>
</template>
