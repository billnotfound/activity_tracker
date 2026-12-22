// Classic (Memphis) UI bootstrap — default UI edition.
// Dynamically imported by src/main.js so its global styles and theme module
// remain completely isolated from the Fluent 2 / Material Design 3 redesign.
import { createApp } from 'vue'
import App from './App.vue'
import router from './router.js'
import './styles/index.scss'
import { useTheme } from './composables/useTheme.js'

export async function mountApp({ apiBase, PrimeVue, initI18n }) {
  // Apply theme & bundled i18n synchronously before mounting — never block
  // first paint on network requests.
  const { applyTheme } = useTheme()
  applyTheme()
  await initI18n()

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
