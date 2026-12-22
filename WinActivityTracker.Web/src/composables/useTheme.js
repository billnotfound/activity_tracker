// Theme Management Composable
// Reads theme definitions from src/styles/theme.config.js and applies them to
// :root as CSS custom properties at runtime.
//
// User preferences (color scheme, dark mode, page transition, auto-color) are
// persisted to localStorage under `theme-settings`.
//
// To change theme colors, edit theme.config.js — no rebuild needed.
import { useActivityDay } from './useActivityDay.js'
import { useBackground } from './useBackground.js'
import { extractRippleOrigin, runThemeRipple } from '../utils/themeRipple.js'
import { activityDayStart, summaryQuery } from '../utils/activityDay.js'
import { ref, computed, watch, nextTick } from 'vue'
import {
  THEMES,
  STATUS_COLORS,
  DEFAULT_LIGHT_THEME,
  DEFAULT_DARK_THEME,
} from '../styles/theme.config.js'

const STORAGE_KEY = 'theme-settings'
const POLARITY_SWITCH_DELAY_MS = 500
const bg = useBackground()

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

// ---------- shared reactive state ----------
const isDark = ref(false)
const lightTheme = ref(DEFAULT_LIGHT_THEME)
const darkTheme = ref(DEFAULT_DARK_THEME)
const autoColor = ref(false)
const autoColorStatus = ref('idle')
let autoRevision = 0
let autoController = null
const pageTransition = ref('slide')          // 'slide' | 'geometric'
// User overrides keyed by CSS variable name, e.g. { 'primary-color': '#abcdef' }
const overrides = ref({})
const customThemes = ref({ light: null, dark: null })

// ---------- load persisted settings ----------
if (typeof window !== 'undefined') {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored) {
    try {
      const s = JSON.parse(stored)
      isDark.value = s.isDark ?? false
      lightTheme.value = s.lightTheme ?? DEFAULT_LIGHT_THEME
      darkTheme.value = s.darkTheme ?? DEFAULT_DARK_THEME
      autoColor.value = s.autoColor ?? false
      pageTransition.value = s.pageTransition ?? 'slide'
      overrides.value = s.overrides ?? {}
      customThemes.value = normalizeCustomThemes(s.customThemes)
      const legacyPalette = normalizePalette(s.customPalette)
      if (!customThemes.value.light && legacyPalette) {
        customThemes.value = { ...customThemes.value, light: { name: 'Custom', colors: legacyPalette } }
      }
    } catch (e) {
      console.warn('Failed to parse theme settings:', e)
    }
  }
}

// ---------- derived ----------
const appliedIsDark = ref(isDark.value)
const themeRevision = ref(0)
let polarityTimer = null
let pendingRippleOrigin = null

function wallpaperThemeDefinition(mode) {
  const isDarkTheme = mode === 'dark'
  const slotKey = bg.separateWallpapers.value ? mode : 'shared'
  const slot = bg.getSlotState(slotKey)
  if (!slot.hasWallpaper || !slot.candidates.length) return null
  const idx = Math.max(0, Math.min(slot.candidates.length - 1, slot.selectedSeedIndex || 0))
  const cand = slot.candidates[idx] || slot.candidates[0]
  if (!cand) return null
  const scheme = isDarkTheme ? cand.dark : cand.light
  if (!scheme) return null
  const neutral = isDarkTheme
    ? {
        'surface-ground': '#000000', 'surface-card': '#101010',
        'surface-100': '#181818', 'surface-200': '#2B2B2B',
        'surface-300': '#424242', 'surface-400': '#A0A0A0',
        'text-color': '#FFFFFF', 'border-color': '#666666',
      }
    : {
        'surface-ground': '#FFFFFF', 'surface-card': '#FFFFFF',
        'surface-100': '#F5F5F5', 'surface-200': '#E5E5E5',
        'surface-300': '#CCCCCC', 'surface-400': '#777777',
        'text-color': '#000000', 'border-color': '#000000',
      }
  return {
    id: `wallpaper-${mode}`,
    name: 'Wallpaper',
    description: '',
    isDark: isDarkTheme,
    isWallpaperTheme: true,
    orbColors: isDarkTheme
      ? (cand.orbDark || cand.darkSwatches)
      : (cand.orbLight || cand.swatches),
    colors: {
      'primary-color': scheme['primary-color'],
      'secondary-color': scheme['secondary-color'],
      'accent-color': scheme['accent-color'],
      'primary-container': scheme['primary-container'],
      'on-primary-container': scheme['on-primary-container'],
      'secondary-container': scheme['secondary-container'],
      'on-secondary-container': scheme['on-secondary-container'],
      ...neutral,
    },
  }
}

const availableThemes = computed(() => {
  const result = {}
  const wpLight = wallpaperThemeDefinition('light')
  const wpDark = wallpaperThemeDefinition('dark')
  if (wpLight) result['wallpaper-light'] = wpLight
  if (wpDark) result['wallpaper-dark'] = wpDark
  Object.assign(result, THEMES)
  if (customThemes.value.light) result['custom-light'] = customThemeDefinition('light', customThemes.value.light)
  if (customThemes.value.dark) result['custom-dark'] = customThemeDefinition('dark', customThemes.value.dark)
  return result
})

const effectiveLightThemeId = computed(() => {
  if (lightTheme.value === 'wallpaper-light' && !availableThemes.value['wallpaper-light']) {
    return DEFAULT_LIGHT_THEME
  }
  return availableThemes.value[lightTheme.value] ? lightTheme.value : DEFAULT_LIGHT_THEME
})

const effectiveDarkThemeId = computed(() => {
  if (darkTheme.value === 'wallpaper-dark' && !availableThemes.value['wallpaper-dark']) {
    return DEFAULT_DARK_THEME
  }
  return availableThemes.value[darkTheme.value] ? darkTheme.value : DEFAULT_DARK_THEME
})

const activeThemeId = computed(() =>
  appliedIsDark.value ? effectiveDarkThemeId.value : effectiveLightThemeId.value
)

const activeTheme = computed(() =>
  availableThemes.value[activeThemeId.value] ?? THEMES[appliedIsDark.value ? DEFAULT_DARK_THEME : DEFAULT_LIGHT_THEME]
)

// ---------- core: write CSS vars to :root ----------
let prevThemeId = null

function applyTheme() {
  if (typeof document === 'undefined') return

  const targetPolarity = appliedIsDark.value ? 'dark' : 'light'
  if (bg.activePolarity.value !== targetPolarity) {
    bg.activePolarity.value = targetPolarity
  }

  const theme = activeTheme.value
  const root = document.documentElement

  // Swap theme-* class directly instead of scanning classList.
  if (prevThemeId) root.classList.remove(`theme-${prevThemeId}`)
  root.classList.remove('dark-mode')
  root.classList.add(`theme-${theme.id}`)
  if (theme.isDark) root.classList.add('dark-mode')
  prevThemeId = theme.id

  // Apply colors as CSS variables
  for (const [key, value] of Object.entries(theme.colors)) {
    root.style.setProperty(`--${key}`, value)
  }

  // Apply user overrides on top
  for (const [key, value] of Object.entries(overrides.value)) {
    if (value && ['primary-color','secondary-color','accent-color'].includes(key)) root.style.setProperty(`--${key}`, value)
  }
  const tokens = {
    'text-color-secondary': theme.isDark ? '#B8B8B8' : '#595959',
    'surface-500': theme.isDark ? '#B8B8B8' : '#595959',
    ...STATUS_COLORS[theme.isDark ? 'dark' : 'light'],
    'focus-ring': theme.isDark ? '#91BFFF' : '#234F9D',
    'on-primary': foreground(root.style.getPropertyValue('--primary-color')),
    'on-secondary': foreground(root.style.getPropertyValue('--secondary-color')),
    // Decorative palette colors are often too light to be used as text
    // (#F4A261 on white is 2:1). `primary-ink` keeps the hue but is pulled
    // toward the text color until it reaches 4.5:1 on cards.
    'primary-ink': readableInk(
      root.style.getPropertyValue('--primary-color').trim(),
      theme.colors['surface-card'],
      theme.colors['text-color'],
    ),
  }
  for (const [key, value] of Object.entries(tokens)) root.style.setProperty(`--${key}`, value)

  bg.applyBackgroundVars({
    isDark: Boolean(theme.isDark),
    cardHex: theme.colors['surface-card'],
    baseTextHex: theme.colors['text-color'],
    baseSecondaryHex: tokens['text-color-secondary'],
    primaryHex: root.style.getPropertyValue('--primary-color').trim(),
  })
  themeRevision.value += 1
}

function parseHex(color) {
  return /^#[0-9a-f]{6}$/i.test(color || '') ? [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)) : null
}

function luminance(rgb) {
  return rgb.map(v => v / 255)
    .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
    .reduce((a, x, i) => a + x * [.2126, .7152, .0722][i], 0)
}

function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + .05) / (lo + .05)
}

function readableInk(color, background, ink) {
  const fg = parseHex(color), bg = parseHex(background), target = parseHex(ink)
  if (!fg || !bg || !target) return color || ink
  for (let step = 0; step <= 20; step++) {
    const t = step / 20
    const mixed = fg.map((v, i) => Math.round(v + (target[i] - v) * t))
    if (contrastRatio(mixed, bg) >= 4.5) return `#${mixed.map(v => v.toString(16).padStart(2, '0')).join('')}`
  }
  return ink
}

function foreground(color) {
  const rgb = /^#[0-9a-f]{6}$/i.test(color || '') ? [1,3,5].map(i => parseInt(color.slice(i,i+2),16)/255) : [0,0,0]
  const l = rgb.map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4).reduce((a,x,i) => a+x*[.2126,.7152,.0722][i],0)
  return l > .179 ? '#000000' : '#FFFFFF'
}
// ---------- persistence ----------
function saveSettings() {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    isDark: isDark.value,
    lightTheme: lightTheme.value,
    darkTheme: darkTheme.value,
    autoColor: autoColor.value,
    pageTransition: pageTransition.value,
    overrides: overrides.value,
    customThemes: customThemes.value,
  }))
}

// Independent delayed light <-> dark switch (500ms, never bound to animation events).
// When actively triggered by user click, reveals the new polarity via a circular ripple.
watch(isDark, (nextDark) => {
  saveSettings()
  if (polarityTimer) {
    clearTimeout(polarityTimer)
    polarityTimer = null
  }
  if (nextDark === appliedIsDark.value) {
    pendingRippleOrigin = null
    return
  }
  if (prefersReducedMotion()) {
    pendingRippleOrigin = null
    appliedIsDark.value = nextDark
    applyTheme()
    return
  }
  const capturedOrigin = pendingRippleOrigin
  pendingRippleOrigin = null
  polarityTimer = setTimeout(() => {
    polarityTimer = null
    runThemeRipple(capturedOrigin, async () => {
      appliedIsDark.value = isDark.value
      applyTheme()
      await nextTick()
    })
  }, POLARITY_SWITCH_DELAY_MS)
})

// Re-apply immediately for palette/override/wallpaper changes within the same polarity.
watch([lightTheme, darkTheme, overrides, customThemes], () => {
  applyTheme()
  saveSettings()
})

watch(
  [
    bg.separateWallpapers,
    bg.hasWallpaper,
    bg.extractedPalette,
    bg.selectedSeedIndex,
    () => bg.slots.shared.hasWallpaper,
    () => bg.slots.shared.extractedPalette,
    () => bg.slots.shared.selectedSeedIndex,
    () => bg.slots.light.hasWallpaper,
    () => bg.slots.light.extractedPalette,
    () => bg.slots.light.selectedSeedIndex,
    () => bg.slots.dark.hasWallpaper,
    () => bg.slots.dark.extractedPalette,
    () => bg.slots.dark.selectedSeedIndex,
  ],
  () => {
    applyTheme()
  }
)

watch(
  () => bg.wallpaperColorApplyRequest.value.seq,
  (seq) => {
    if (!seq) return
    const slotKey = bg.wallpaperColorApplyRequest.value.slotKey || 'shared'
    autoColor.value = false
    overrides.value = {}
    if (slotKey === 'light') {
      lightTheme.value = 'wallpaper-light'
    } else if (slotKey === 'dark') {
      darkTheme.value = 'wallpaper-dark'
    } else {
      lightTheme.value = 'wallpaper-light'
      darkTheme.value = 'wallpaper-dark'
    }
  }
)

watch([autoColor, pageTransition], saveSettings)

function normalizePalette(colors) {
  if (!Array.isArray(colors) || colors.length !== 3) return null
  const normalized = colors.map(color => String(color || '').trim().toUpperCase())
  return normalized.every(color => /^#[0-9A-F]{6}$/.test(color)) ? normalized : null
}

function paletteOverrides(colors) {
  return {
    'primary-color': colors[0],
    'secondary-color': colors[1],
    'accent-color': colors[2],
  }
}

function normalizeCustomTheme(value) {
  const name = String(value?.name || '').trim().slice(0, 40)
  const colors = normalizePalette(value?.colors)
  return name && colors ? { name, colors } : null
}

function normalizeCustomThemes(value) {
  return {
    light: normalizeCustomTheme(value?.light),
    dark: normalizeCustomTheme(value?.dark),
  }
}

function customThemeDefinition(mode, saved) {
  const isDarkTheme = mode === 'dark'
  const neutral = isDarkTheme
    ? {
        'surface-ground': '#000000', 'surface-card': '#101010',
        'surface-100': '#181818', 'surface-200': '#2B2B2B',
        'surface-300': '#424242', 'surface-400': '#A0A0A0',
        'text-color': '#FFFFFF', 'border-color': '#666666',
      }
    : {
        'surface-ground': '#FFFFFF', 'surface-card': '#FFFFFF',
        'surface-100': '#F5F5F5', 'surface-200': '#E5E5E5',
        'surface-300': '#CCCCCC', 'surface-400': '#777777',
        'text-color': '#000000', 'border-color': '#000000',
      }
  return {
    id: `custom-${mode}`,
    name: saved.name,
    description: '',
    isDark: isDarkTheme,
    colors: { ...paletteOverrides(saved.colors), ...neutral },
  }
}

function colorMetrics(value) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(value || '').trim())
  if (!match) return null
  const number = Number.parseInt(match[1], 16)
  const r = ((number >> 16) & 255) / 255
  const g = ((number >> 8) & 255) / 255
  const b = (number & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  let hue = 0
  if (delta) {
    if (max === r) hue = 60 * (((g - b) / delta) % 6)
    else if (max === g) hue = 60 * ((b - r) / delta + 2)
    else hue = 60 * ((r - g) / delta + 4)
  }
  if (hue < 0) hue += 360
  const lightness = (max + min) / 2
  const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0
  return { r: r * 255, g: g * 255, b: b * 255, hue, saturation, lightness }
}

function hasDistinctColors(colors) {
  const metrics = colors.map(colorMetrics)
  if (metrics.some(value => !value)) return false
  for (let left = 0; left < metrics.length; left++) {
    for (let right = left + 1; right < metrics.length; right++) {
      const a = metrics[left]
      const b = metrics[right]
      const rgbDistance = Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b)
      const hueDistance = Math.min(Math.abs(a.hue - b.hue), 360 - Math.abs(a.hue - b.hue))
      const lightnessDistance = Math.abs(a.lightness - b.lightness)
      if (rgbDistance < 72) return false
      if (a.saturation > 0.14 && b.saturation > 0.14 && hueDistance < 22 && lightnessDistance < 0.2) return false
      if (a.saturation <= 0.14 && b.saturation <= 0.14 && lightnessDistance < 0.22) return false
    }
  }
  return true
}

export function useTheme() {
  const toggleDark = (eventOrOrigin = null) => {
    pendingRippleOrigin = extractRippleOrigin(eventOrOrigin)
    isDark.value = !isDark.value
  }

  const setLightTheme = (id) => {
    const selected = availableThemes.value[id]
    if (selected && !selected.isDark) lightTheme.value = id
  }

  const setDarkTheme = (id) => {
    const selected = availableThemes.value[id]
    if (selected?.isDark) darkTheme.value = id
  }

  // Back-compat with old API (single colorScheme that maps to light theme)
  const colorScheme = computed({
    get: () => lightTheme.value,
    set: (v) => setLightTheme(v),
  })
  const setColorScheme = setLightTheme

  const setAutoColor = (v) => {
    autoRevision++
    autoController?.abort()
    autoColor.value = v
    autoColorStatus.value = v ? 'loading' : 'idle'
    if (!v) overrides.value = {}
    else refreshAutoColor()
  }
  const setPageTransition = (v) => { pageTransition.value = v }

  // Override a single CSS variable (used by color picker / auto-color)
  const setOverride = (key, value) => {
    if (value) overrides.value = { ...overrides.value, [key]: value }
    else {
      const next = { ...overrides.value }
      delete next[key]
      overrides.value = next
    }
  }

  const clearOverrides = () => { overrides.value = {} }

  const saveCustomTheme = (mode, name, colors) => {
    if (mode !== 'light' && mode !== 'dark') return false
    const normalized = normalizeCustomTheme({ name, colors })
    if (!normalized) return false
    autoColor.value = false
    overrides.value = {}
    customThemes.value = { ...customThemes.value, [mode]: normalized }
    if (mode === 'dark') {
      darkTheme.value = 'custom-dark'
      isDark.value = true
    } else {
      lightTheme.value = 'custom-light'
      isDark.value = false
    }
    return true
  }

  // Pick the first distinct three-color palette from at most the five most-used
  // processes. Near-identical hues or RGB positions are skipped; if none of the
  // first five works, remove overrides and return to the selected theme.
  const applyAutoColor = async (candidates, expectedRevision) => {
    if (!autoColor.value) return false
    if (expectedRevision !== undefined) {
      if (expectedRevision !== autoRevision) return false
    } else {
      autoRevision++
      autoController?.abort()
    }
    const revision = autoRevision
    let palettes = Array.isArray(candidates) ? candidates : []

    // Backwards compatibility for callers that pass one process name.
    if (!palettes.length && typeof candidates === 'string' && candidates) {
      try {
        const response = await fetch(`/api/icons/${encodeURIComponent(candidates)}`)
        if (response.ok) palettes = [await response.json()]
      } catch (error) {
        console.warn('Auto color failed:', error)
      }
    }

    if (!autoColor.value || revision !== autoRevision) return false
    for (const palette of palettes.slice(0, 5)) {
      const colors = [palette.colorPrimary, palette.colorSecondary, palette.colorAccent]
      if (!hasDistinctColors(colors)) continue
      const next = paletteOverrides(colors)
      if (JSON.stringify(next) !== JSON.stringify(overrides.value)) overrides.value = next
      autoColorStatus.value = 'applied'
      return true
    }

    autoColorStatus.value = 'fallback'
    if (Object.keys(overrides.value).length) overrides.value = {}
    return false
  }

  const refreshAutoColor = async () => {
    if (!autoColor.value) return
    const revision = ++autoRevision
    autoController?.abort()
    const controller = new AbortController()
    autoController = controller
    autoColorStatus.value = 'loading'
    try {
      const now = new Date()
      const start = activityDayStart(now, useActivityDay().effectiveDayStart.value)
      const response = await fetch(`/api/summary/range?${summaryQuery(start,now)}`, { signal: controller.signal })
      if (!response.ok) throw new Error('summary')
      const summary = await response.json()
      const items = (summary.items || []).slice().sort((a,b) => b.totalSeconds-a.totalSeconds).slice(0,5)
      const palettes = await Promise.all(items.map(async item => {
        const r = await fetch(`/api/icons/${encodeURIComponent(item.processName)}`, { signal: controller.signal })
        if (!r.ok) throw new Error('icon')
        return r.json()
      }))
      if (revision === autoRevision && autoColor.value) await applyAutoColor(palettes, revision)
    } catch (e) { if (e.name !== 'AbortError' && revision === autoRevision) autoColorStatus.value = 'error' }
  }
  const enableWallpaperDynamicColor = (seedIndex = null, targetSlot = null) => {
    autoColor.value = false
    overrides.value = {}
    if (typeof seedIndex === 'number') {
      bg.setSelectedSeedIndex(seedIndex, targetSlot)
    }
    if (targetSlot === 'light') {
      lightTheme.value = 'wallpaper-light'
    } else if (targetSlot === 'dark') {
      darkTheme.value = 'wallpaper-dark'
    } else {
      lightTheme.value = 'wallpaper-light'
      darkTheme.value = 'wallpaper-dark'
    }
  }

  return {
    autoColorStatus, refreshAutoColor,
    // state
    isDark,
    appliedIsDark,
    themeRevision,
    lightTheme: effectiveLightThemeId,
    darkTheme: effectiveDarkThemeId,
    colorScheme,           // legacy alias for lightTheme
    activeThemeId,
    activeTheme,
    autoColor,
    pageTransition,
    overrides,
    customThemes,
    themes: availableThemes,

    // actions
    toggleDark,
    setLightTheme,
    setDarkTheme,
    enableWallpaperDynamicColor,
    setColorScheme,        // legacy
    setAutoColor,
    setPageTransition,
    setOverride,
    clearOverrides,
    saveCustomTheme,
    applyAutoColor,
    applyTheme,
  }
}
