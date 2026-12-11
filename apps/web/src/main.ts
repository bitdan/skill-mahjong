import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import HomeView from './views/HomeView.vue'
import LocalView from './views/LocalView.vue'
import CatalogView from './views/CatalogView.vue'
import RulesView from './views/RulesView.vue'
import EntryView from './views/EntryView.vue'
import RoomView from './views/RoomView.vue'
import './style.css'

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: (to, _from, position) => position ?? (to.hash ? { el: to.hash } : { top: 0 }),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/local', name: 'local', component: LocalView },
    { path: '/catalog', name: 'catalog', component: CatalogView },
    { path: '/rules', name: 'rules', component: RulesView },
    { path: '/create', name: 'create', component: EntryView, props: { create: true } },
    { path: '/join/:code?', name: 'join', component: EntryView, props: { create: false } },
    { path: '/room/:code', name: 'room', component: RoomView },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

createApp(App).use(createPinia()).use(router).mount('#app')
