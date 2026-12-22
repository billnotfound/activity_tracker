import { computed, readonly, ref } from 'vue'
import { normalizeDayStart } from '../utils/activityDay.js'

const CACHE_KEY = 'wta-activity-day-cache'

const nightOwl = ref(false)
const dayStartMinutes = ref(240)
const loaded = ref(false)
const saving = ref(false)
const error = ref('')
let revision = 0
let inFlightLoad = null

// Hydrate last-known activity-day boundary synchronously so first render never
// blocks waiting on an HTTP round-trip to /api/settings.
if (typeof localStorage !== 'undefined') {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
    if (cached && typeof cached === 'object') {
      nightOwl.value = cached.nightOwlMode === true
      dayStartMinutes.value = normalizeDayStart(cached.dayStartMinutes ?? 240)
    }
  } catch { /* ignore malformed cache */ }
}

const effectiveDayStart = computed(() => nightOwl.value ? dayStartMinutes.value : 0)
const dayStartTime = computed(() => {
  const hours = Math.floor(dayStartMinutes.value / 60)
  const minutes = dayStartMinutes.value % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
})

function persistCache() {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      nightOwlMode: nightOwl.value,
      dayStartMinutes: dayStartMinutes.value,
    }))
  } catch { /* ignore storage quota errors */ }
}

function applyActivityDaySettings(settings) {
  nightOwl.value = settings.nightOwlMode === true
  dayStartMinutes.value = normalizeDayStart(settings.dayStartMinutes ?? 240)
  loaded.value = true
  error.value = ''
  persistCache()
}

export function initializeActivityDay(settings) {
  if (!loaded.value) applyActivityDaySettings(settings)
}

export async function loadActivityDay() {
  if (saving.value) return
  if (inFlightLoad) return inFlightLoad
  const current = ++revision
  inFlightLoad = (async () => {
    try {
      const response = await fetch('/api/settings', { signal: AbortSignal.timeout(3000) })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const settings = await response.json()
      if (current === revision) applyActivityDaySettings(settings)
    } catch (e) {
      if (current === revision) error.value = e.message
    } finally {
      inFlightLoad = null
    }
  })()
  return inFlightLoad
}

async function saveActivityDay(values) {
  if (!loaded.value || saving.value) return
  revision++
  saving.value = true
  error.value = ''
  try {
    // Send only these fields so unsaved tracking/database forms stay untouched.
    const response = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const settings = await response.json()
    applyActivityDaySettings(settings)
  } catch (e) {
    error.value = e.message
  } finally {
    saving.value = false
  }
}

export function useActivityDay() {
  return {
    nightOwl: readonly(nightOwl),
    effectiveDayStart, dayStartTime,
    activityDayLoaded: readonly(loaded), activityDaySaving: readonly(saving),
    activityDayError: readonly(error),
    saveActivityDay, loadActivityDay,
  }
}
