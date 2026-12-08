// Vue application entry point.
//
// Dispatches to either the Classic (Memphis, default) UI shell or the optional
// Fluent 2 / Material Design 3 Redesign UI shell via dynamic import(), so Vite
// emits separate CSS/JS bundles and zero global styles leak between UIs.
//
// API base: always uses relative URLs (''). In development, Vite's proxy
// (vite.config.js) forwards /api → backend. In production, the SPA is served
// from the same Kestrel origin, so /api resolves to the correct port automatically.
import { initI18n } from './i18n/index.js'
import { loadActivityDay } from './composables/useActivityDay.js'
import { getUiEdition } from './composables/useUiEdition.js'

// Shared PrimeVue runtime + icon font
import PrimeVue from 'primevue/config'
import 'primeicons/primeicons.css'

const apiBase = ''

async function boot() {
  const edition = getUiEdition()
  const { mountApp } = edition === 'redesign'
    ? await import('./redesign/boot.js')
    : await import('./classicBoot.js')

  await mountApp({ apiBase, PrimeVue, initI18n, loadActivityDay })
}

boot()
