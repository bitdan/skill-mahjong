<script setup lang="ts">
import { onMounted, ref, useId } from 'vue'

defineProps<{ title: string }>()
const emit = defineEmits<{ dismiss: [] }>()
const dialog = ref<HTMLDialogElement>()
const titleId = useId()

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" :aria-labelledby="titleId" class="modal" @cancel.prevent="emit('dismiss')">
    <div class="modal-head">
      <h2 :id="titleId">{{ title }}</h2>
      <button type="button" class="icon-button" aria-label="关闭窗口" @click="emit('dismiss')">×</button>
    </div>
    <slot />
  </dialog>
</template>
