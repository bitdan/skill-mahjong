<script setup lang="ts">
import type { SkillDefinition } from '@skill-mahjong/cards'
import { computed } from 'vue'
import { cardClass, cardKind, cardScope, rarityStyles, shortRule, timingLabel } from '../lib/cards'

const props = defineProps<{ card: SkillDefinition }>()
defineEmits<{ select: [] }>()

const kind = computed(() => cardKind(props.card))
const scopeNames = { 自: '作用于自己', 单: '作用于一人', 全: '作用于全场' } as const
</script>

<template>
  <button
    class="skill-card"
    type="button"
    :data-rarity="rarityStyles[card.rarity]"
    :data-kind="kind"
    :aria-label="`${card.name}，${card.rarity}，${timingLabel(card)}`"
    @click="$emit('select')"
  >
    <span class="card-body">
      <span class="card-top">
        <span class="card-seal" aria-hidden="true">{{ cardClass(card) }}</span>
        <span class="card-scope" :title="scopeNames[cardScope(card)]" aria-hidden="true">{{ cardScope(card) }}</span>
      </span>
      <span class="card-art" aria-hidden="true">
        <span class="card-glyph">{{ card.name.charAt(0) }}</span>
      </span>
      <strong class="card-title">{{ card.name }}</strong>
      <span class="card-timing" :data-kind="kind"><span v-if="kind === 'response'" aria-hidden="true">⚡</span>{{ timingLabel(card) }}</span>
      <span class="card-rule">{{ shortRule(card) }}</span>
      <span class="card-foot"><span>{{ card.id }}</span><span>{{ card.rarity }}</span></span>
    </span>
  </button>
</template>
