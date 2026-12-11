<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { RouterLink, RouterView } from 'vue-router'
import { registerSW } from 'virtual:pwa-register'

const online = ref(navigator.onLine)
const year = new Date().getFullYear()
const offlineReady = ref(false)
registerSW({
  immediate: true,
  onOfflineReady() { offlineReady.value = true },
  // 装到桌面的 App 常常一直开着不刷新：回到前台和每 30 分钟各检查一次新版本，有就自动切换
  onRegisteredSW(_url, registration) {
    if (!registration) return
    const check = () => { if (navigator.onLine) void registration.update().catch(() => undefined) }
    window.setInterval(check, 30 * 60 * 1000)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
  },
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
        <RouterLink to="/">首页</RouterLink>
        <RouterLink to="/catalog">图鉴</RouterLink>
        <RouterLink to="/rules">规则</RouterLink>
      </nav>
    </div>
  </header>
  <main id="main" class="shell site-main">
    <div v-if="!online" class="notice" role="status">设备已离线。可以浏览图鉴和规则，联网后再进房间。</div>
    <div v-if="offlineReady" class="notice notice-actions" role="status">
      <span>图鉴和规则已可离线浏览。</span>
      <button class="text-button" type="button" @click="offlineReady = false">知道了</button>
    </div>
    <RouterView />
  </main>
  <footer class="site-footer shell">
    <span>© {{ year }} bitdan · <a href="https://github.com/bitdan/skill-mahjong" target="_blank" rel="noopener">GitHub</a></span>
    <button v-if="installPrompt" type="button" class="footer-install" @click="install">安装到桌面</button>
    <RouterLink v-else-if="showIosHint" to="/rules#install">添加到主屏幕</RouterLink>
  </footer>
</template>
