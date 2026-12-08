// Classic (Memphis) UI bootstrap — default UI edition.
// Dynamically imported by src/main.js so its global styles and theme module
// remain completely isolated from the Fluent 2 / Material Design 3 redesign.
import { createApp } from 'vue'
import App from './App.vue'
import router from './router.js'
import './styles/index.scss'
import { useTheme } from './composables/useTheme.js'

export async function mountApp({ apiBase, PrimeVue, initI18n, loadActivityDay }) {
  await initI18n()
  await loadActivityDay()

  // Apply theme BEFORE mounting so the first paint already has correct colors
  const { applyTheme } = useTheme()
  applyTheme()

  const app = createApp(App)

  app.use(router)
  app.use(PrimeVue, {
    ripple: true,
    unstyled: false,
  })
  app.provide('apiBase', apiBase)

  await router.isReady()
  app.mount('#app')
}
