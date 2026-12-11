import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { CARD_CATALOG_VERSION } from '@skill-mahjong/cards'
import { discardCard, makeDeckState, takeCards } from '@skill-mahjong/core'
import { defaultSettings, type PoolConfig } from '@skill-mahjong/shared'
import { readLocal, writeLocal } from '../lib/storage'
import { poolSize } from '../lib/pool'
import { newId } from '../lib/id'

type DeckState = ReturnType<typeof makeDeckState>

interface LocalSave {
  version: string
  pool: PoolConfig
  deck: DeckState
  lastDrawnId: string | null
  revealed: boolean
}

export const useLocalStore = defineStore('local', () => {
  const pool = shallowRef<PoolConfig>({ mode: 'classic' })
  const save = shallowRef<LocalSave>()
  const loading = ref(true)
  const saving = ref(false)
  const saveError = ref('')
  const handLimit = defaultSettings.handLimit
  const hand = computed(() => save.value?.deck.hands[0] ?? [])
  const canDraw = computed(() => !!save.value && !saving.value && hand.value.length <= handLimit &&
    (save.value.deck.deck.length + save.value.deck.discardPile.length) > 0)

  let loadTask: Promise<void> | undefined

  function load() {
    loadTask ??= Promise.allSettled([readLocal<PoolConfig>('pool'), readLocal<LocalSave>('deck')])
      .then(([storedPool, storedDeck]) => {
        if (storedPool.status === 'fulfilled' && storedPool.value) pool.value = storedPool.value
        if (storedDeck.status === 'fulfilled' && storedDeck.value?.version === CARD_CATALOG_VERSION) {
          save.value = storedDeck.value
        }
        if (storedPool.status === 'rejected' || storedDeck.status === 'rejected') {
          saveError.value = '无法读取此设备的存档，仍可使用单机模式。'
        }
        loading.value = false
      })
    return loadTask
  }

  async function persist(key: 'pool' | 'deck', value: PoolConfig | LocalSave) {
    saving.value = true
    try {
      await writeLocal(key, value)
      saveError.value = ''
    } catch {
      saveError.value = '无法保存到此设备。关闭页面后可能丢失进度。'
    } finally {
      saving.value = false
    }
  }

  async function setPool(config: PoolConfig) {
    pool.value = config
    await persist('pool', config)
  }

  async function setSave(next: LocalSave) {
    save.value = next
    await persist('deck', next)
  }

  async function start(config = pool.value) {
    if (saving.value || poolSize(config) < defaultSettings.initialCards) return
    const deck = makeDeckState(config, newId(), 1, defaultSettings.initialCards)
    await setSave({ version: CARD_CATALOG_VERSION, pool: config, deck, lastDrawnId: null, revealed: true })
  }

  async function draw() {
    if (!save.value || !canDraw.value || !save.value.revealed) return
    const { state, drawn } = takeCards(save.value.deck, 0, 1)
    if (drawn[0]) await setSave({ ...save.value, deck: state, lastDrawnId: drawn[0].instanceId, revealed: false })
  }

  async function reveal() {
    if (save.value && !saving.value && !save.value.revealed) await setSave({ ...save.value, revealed: true })
  }

  async function discard(instanceId: string) {
    if (!save.value || saving.value || !hand.value.some((card) => card.instanceId === instanceId)) return
    const discardLatest = save.value.lastDrawnId === instanceId
    await setSave({
      ...save.value,
      deck: discardCard(save.value.deck, 0, instanceId),
      lastDrawnId: discardLatest ? null : save.value.lastDrawnId,
      revealed: discardLatest || save.value.revealed,
    })
  }

  return { pool, save, loading, saving, saveError, handLimit, hand, canDraw, load, setPool, start, draw, reveal, discard }
})
