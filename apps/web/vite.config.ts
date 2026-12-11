import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

// 开发时可以用 API_PROXY_TARGET 把请求转给另一个后端，例如本地跑的新版服务。
const apiTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:3000'

export default defineConfig({
  plugins: [
    vue(),
    VitePWA({
      // 发现新版本就直接切换并刷新，不再提示用户点「更新」；房间状态在服务器上，刷新后会自动重连
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
        name: '技能麻将',
        short_name: '技能麻将',
        description: '线下四人麻将的技能牌助手',
        lang: 'zh-CN',
        start_url: '/',
        display: 'standalone',
        theme_color: '#0e2a22',
        background_color: '#0e2a22',
        icons: [
          { src: 'tile-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'tile-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{html,js,css,png,webp,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api(?:\/|$)/, /^\/socket\.io(?:\/|$)/],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false },
      '/socket.io': { target: apiTarget, changeOrigin: false, ws: true },
    },
  },
})
