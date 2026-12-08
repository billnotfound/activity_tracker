// Redesign router — mirrors the exact URL structure and compatibility redirects
// of the Classic router while lazy-loading the Redesign view components.
import { createRouter, createWebHistory } from 'vue-router'

export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./views/Dashboard.vue') },
    { path: '/history', component: () => import('./views/History.vue') },
    { path: '/tags', redirect: { path: '/settings', query: { section: 'tags' } } },
    { path: '/time', redirect: { path: '/settings', query: { section: 'time' } } },
    { path: '/settings', component: () => import('./views/Settings.vue') },
  ],
})
