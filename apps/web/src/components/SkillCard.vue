<script setup lang="ts">
import type { SkillDefinition } from '@skill-mahjong/cards'
import { categoryMarks, rarityStyles, shortRule } from '../lib/cards'

defineProps<{ card: SkillDefinition }>()
defineEmits<{ select: [] }>()
</script>

<template>
  <button class="skill-card" type="button" :data-rarity="rarityStyles[card.rarity]" @click="$emit('select')">
    <span class="card-top"><span class="card-number">{{ card.id }}</span><span class="card-rarity">{{ card.rarity }}</span></span>
    <span class="card-art" aria-hidden="true">
      <span class="card-lines"></span>
      <span class="card-glyph">{{ categoryMarks[card.category] }}</span>
    </span>
    <strong class="card-title">{{ card.name }}</strong>
    <span class="card-timing">{{ card.timing }}</span>
    <span class="card-rule">{{ shortRule(card) }}</span>
  </button>
</template>
