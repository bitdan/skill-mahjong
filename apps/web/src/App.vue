<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { RouterLink, RouterView } from 'vue-router'
import { registerSW } from 'virtual:pwa-register'

const online = ref(navigator.onLine)
const needsUpdate = ref(false)
const offlineReady = ref(false)
const appUpdate = registerSW({
  onNeedRefresh() { needsUpdate.value = true },
  onOfflineReady() { offlineReady.value = true },
})

// 浏览器支持安装时（Chrome、Edge、三星浏览器等）直接弹出系统安装框；
// iPhone 不支持这个事件，只在 Safari 未安装时给出添加说明的入口。
interface InstallPrompt extends Event { prompt: () => Promise<void> }
const installPrompt = ref<InstallPrompt | null>(null)
const standalone = window.matchMedia('(display-mode: standalone)').matches
  || (navigator as Navigator & { standalone?: boolean }).standalone === true
const showIosHint = !standalone && /iphone|ipad|ipod/i.test(navigator.userAgent)

function onInstallAvailable(event: Event) {
  event.preventDefault()
  installPrompt.value = event as InstallPrompt
}
function onInstalled() {
  installPrompt.value = null
}
async function install() {
  const prompt = installPrompt.value
  if (!prompt) return
  installPrompt.value = null
  await prompt.prompt()
}
window.addEventListener('beforeinstallprompt', onInstallAvailable)
window.addEventListener('appinstalled', onInstalled)

function onConnectivityChange() {
  online.value = navigator.onLine
}

onMounted(() => {
  window.addEventListener('online', onConnectivityChange)
  window.addEventListener('offline', onConnectivityChange)
})
onUnmounted(() => {
  window.removeEventListener('online', onConnectivityChange)
  window.removeEventListener('offline', onConnectivityChange)
  window.removeEventListener('beforeinstallprompt', onInstallAvailable)
  window.removeEventListener('appinstalled', onInstalled)
})
</script>

<template>
  <a class="skip-link" href="#main">跳到正文</a>
  <header class="site-header">
    <div class="shell header-inner">
      <RouterLink class="brand" to="/">
        <span class="brand-mark" aria-hidden="true">技</span>
        <span>技能麻将</span>
      </RouterLink>
      <nav aria-label="主要导航" class="top-nav">
        <RouterLink to="/local">单机</RouterLink>
        <RouterLink to="/catalog">图鉴</RouterLink>
        <RouterLink to="/rules">规则</RouterLink>
      </nav>
    </div>
  </header>
  <main id="main" class="shell site-main">
    <div v-if="!online" class="notice" role="status">设备已离线。可以继续单机抽卡和浏览图鉴。</div>
    <div v-if="needsUpdate" class="notice notice-actions" role="status">
      <span>有新版本可用。可以在这局结束后更新。</span>
      <button class="text-button" type="button" @click="appUpdate(true)">现在更新</button>
      <button class="text-button" type="button" @click="needsUpdate = false">稍后</button>
    </div>
    <div v-else-if="offlineReady" class="notice notice-actions" role="status">
      <span>单机抽卡和图鉴已可离线使用。</span>
      <button class="text-button" type="button" @click="offlineReady = false">知道了</button>
    </div>
    <RouterView />
  </main>
  <footer class="site-footer shell">
    <span>技能麻将</span>
    <button v-if="installPrompt" type="button" class="footer-install" @click="install">安装到桌面</button>
    <RouterLink v-else-if="showIosHint" to="/rules#install">添加到主屏幕</RouterLink>
  </footer>
</template>
