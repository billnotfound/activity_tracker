// Redesign (Fluent 2 / Material Design 3) UI bootstrap.
// Dynamically imported by src/main.js only when the user selects Fluent or
// Material 3, keeping all global styles and theme state isolated from Classic.
import { createApp } from 'vue'
import App from './App.vue'
import router from './router.js'
import './styles/index.scss'
import { useTheme } from './composables/useTheme.js'

export async function mountApp({ apiBase, PrimeVue, initI18n, loadActivityDay }) {
  // Apply theme CSS variables before any async init to avoid first-paint flash
  const { applyTheme } = useTheme()
  applyTheme()

  await initI18n()
  await loadActivityDay()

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
