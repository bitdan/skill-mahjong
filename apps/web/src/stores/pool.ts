import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import type { PoolConfig } from '@skill-mahjong/shared'
import { readLocal, writeLocal } from '../lib/storage'

// 图鉴里自定义的牌池存在本机，开房时自动带上
export const usePoolStore = defineStore('pool', () => {
  const pool = shallowRef<PoolConfig>({ mode: 'classic' })
  const loading = ref(true)
  const saveError = ref('')
  let loadTask: Promise<void> | undefined

  function load() {
    loadTask ??= readLocal<PoolConfig>('pool')
      .then((stored) => { if (stored) pool.value = stored })
      .catch(() => { saveError.value = '无法读取本机保存的牌池，已使用经典牌池。' })
      .finally(() => { loading.value = false })
    return loadTask
  }

  async function setPool(config: PoolConfig) {
    pool.value = config
    try {
      await writeLocal('pool', config)
      saveError.value = ''
    } catch {
      saveError.value = '无法保存到此设备，刷新后会恢复经典牌池。'
    }
  }

  return { pool, loading, saveError, load, setPool }
})
