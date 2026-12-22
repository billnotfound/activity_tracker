// Theme & Design-System Management Composable (Fluent 2 + Material Design 3)
// Features:
// - Independent 500ms light/dark switch delay (decoupled from DOM animation events)
//   so toggle/dropdown animations play cleanly before the page polarity flips.
// - Material Design 3 dynamic color extraction from custom wallpaper (with clean
//   fallback to MD3 baseline or user-selected preset when no wallpaper is active).
// - Shared surface & element transparency tokens via useBackground().
// - Concrete hex surface tokens so CSS and ECharts Canvas stay 100% synchronized.
import { ref, computed, watch, nextTick } from 'vue'
import {
  THEMES,
  UI_STYLES,
  LEGACY_THEME_MAP,
  STATUS_COLORS,
  DEFAULT_UI_STYLE,
  DEFAULT_LIGHT_THEME,
  DEFAULT_DARK_THEME,
  STYLE_DEFAULT_THEMES,
} from '../styles/theme.config.js'
import { REDESIGN_THEME_STORAGE_KEY } from '../../composables/useUiEdition.js'
import { useBackground } from '../../composables/useBackground.js'
import { buildMaterial3SurfacesFromColors } from '../../utils/wallpaperPalette.js'
import { extractRippleOrigin, runThemeRipple } from '../../utils/themeRipple.js'

const STORAGE_KEY = REDESIGN_THEME_STORAGE_KEY
const COLOR_MODES = new Set(['system', 'light', 'dark', 'schedule'])
const DEFAULT_LIGHT_START = '07:00'
const DEFAULT_DARK_START = '19:00'
// Independent timer delay before applying a light <-> dark polarity switch.
// Deliberately NOT bound to transitionend/animationend events.
const POLARITY_SWITCH_DELAY_MS = 500

function normalizeTimeString(value, fallback) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || '').trim())
  if (!match) return fallback
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return fallback
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function timeToMinutes(value, fallbackMinutes) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ''))
  if (!match) return fallbackMinutes
  return Number(match[1]) * 60 + Number(match[2])
}

function currentLocalMinutes() {
  const now = new Date()
  return now.getHours() * 60 + now.getMinutes()
}

function isScheduledDarkAt(nowMin, lightStartStr, darkStartStr) {
  const lightMin = timeToMinutes(lightStartStr, 420)
  const darkMin = timeToMinutes(darkStartStr, 1140)
  if (lightMin === darkMin) return false
  if (lightMin < darkMin) return nowMin < lightMin || nowMin >= darkMin
  return nowMin >= darkMin && nowMin < lightMin
}

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

// ---------- OS color-scheme listener ----------
const mediaQuery = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null
const systemPrefersDark = ref(mediaQuery ? mediaQuery.matches : false)

// ---------- shared reactive state ----------
const uiStyle = ref(DEFAULT_UI_STYLE)        // 'fluent' | 'md3'
const colorMode = ref('system')              // 'system' | 'light' | 'dark' | 'schedule'
const scheduleLightStart = ref(DEFAULT_LIGHT_START)
const scheduleDarkStart = ref(DEFAULT_DARK_START)
const nowMinutes = ref(currentLocalMinutes())
let scheduleTimer = null
const lightTheme = ref(DEFAULT_LIGHT_THEME)
const darkTheme = ref(DEFAULT_DARK_THEME)
const hasExplicitLightTheme = ref(false)
const hasExplicitDarkTheme = ref(false)
const pageTransition = ref('slide')          // 'slide' | 'geometric'
const overrides = ref({})
const customThemes = ref({ light: null, dark: null })

const bg = useBackground()

// Intended dark state (updates immediately for UI controls & icon morphs)
const isDark = computed(() => {
  if (colorMode.value === 'system') return systemPrefersDark.value
  if (colorMode.value === 'schedule') {
    return isScheduledDarkAt(nowMinutes.value, scheduleLightStart.value, scheduleDarkStart.value)
  }
  return colorMode.value === 'dark'
})

// Applied dark state (actually rendered on :root; lags light<->dark flips by 500ms)
const appliedIsDark = ref(isDark.value)
// Bumped every time applyTheme commits tokens to :root (charts watch this)
const themeRevision = ref(0)
let polarityTimer = null
let pendingRippleOrigin = null

function syncScheduleTicker() {
  if (scheduleTimer) {
    clearTimeout(scheduleTimer)
    scheduleTimer = null
  }
  if (typeof window === 'undefined' || colorMode.value !== 'schedule') return
  nowMinutes.value = currentLocalMinutes()
  const now = new Date()
  const delay = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 200
  scheduleTimer = window.setTimeout(syncScheduleTicker, Math.max(500, delay))
}

function resolveThemeId(id, fallback) {
  if (!id) return fallback
  const mapped = LEGACY_THEME_MAP[id] || id
  if (
    THEMES[mapped]
    || mapped === 'custom-light'
    || mapped === 'custom-dark'
    || mapped === 'wallpaper-light'
    || mapped === 'wallpaper-dark'
  ) return mapped
  return fallback
}

function hydrateFromStorage(raw) {
  if (!raw) return
  try {
    const s = JSON.parse(raw)
    uiStyle.value = UI_STYLES[s.uiStyle] ? s.uiStyle : DEFAULT_UI_STYLE
    if (COLOR_MODES.has(s.colorMode)) {
      colorMode.value = s.colorMode
    } else if (typeof s.isDark === 'boolean') {
      colorMode.value = s.isDark ? 'dark' : 'light'
    } else {
      colorMode.value = 'system'
    }
    scheduleLightStart.value = normalizeTimeString(s.scheduleLightStart, DEFAULT_LIGHT_START)
    scheduleDarkStart.value = normalizeTimeString(s.scheduleDarkStart, DEFAULT_DARK_START)
    hasExplicitLightTheme.value = Boolean(s.hasExplicitLightTheme || (s.lightTheme && s.lightTheme !== DEFAULT_LIGHT_THEME))
    hasExplicitDarkTheme.value = Boolean(s.hasExplicitDarkTheme || (s.darkTheme && s.darkTheme !== DEFAULT_DARK_THEME))
    lightTheme.value = resolveThemeId(s.lightTheme, DEFAULT_LIGHT_THEME)
    darkTheme.value = resolveThemeId(s.darkTheme, DEFAULT_DARK_THEME)
    pageTransition.value = s.pageTransition ?? 'slide'
    overrides.value = s.autoColor ? {} : (s.overrides ?? {})
    customThemes.value = normalizeCustomThemes(s.customThemes)
    const legacyPalette = normalizePalette(s.customPalette)
    if (!customThemes.value.light && legacyPalette) {
      customThemes.value = { ...customThemes.value, light: { name: 'Custom', colors: legacyPalette } }
    }
    appliedIsDark.value = isDark.value
  } catch (e) {
    console.warn('Failed to parse theme settings:', e)
  }
}

let suppressSave = false

if (typeof window !== 'undefined') {
  hydrateFromStorage(localStorage.getItem(STORAGE_KEY))
  syncScheduleTicker()

  mediaQuery?.addEventListener('change', (event) => {
    systemPrefersDark.value = event.matches
  })

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && colorMode.value === 'schedule') syncScheduleTicker()
    })
  }

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY && event.newValue) {
      suppressSave = true
      clearTimeout(polarityTimer)
      polarityTimer = null
      hydrateFromStorage(event.newValue)
      syncScheduleTicker()
      applyTheme()
      suppressSave = false
    }
  })
}

// ---------- color math helpers (concrete #RRGGBB for CSS + ECharts Canvas) ----------
function parseHex(hex) {
  const clean = String(hex || '').trim()
  const match = /^#([0-9a-f]{6})$/i.exec(clean)
  if (!match) return [0, 103, 192]
  const n = parseInt(match[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function toHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)))
  return '#' + [clamp(r), clamp(g), clamp(b)]
    .map(v => v.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}

function mixHex(baseHex, tintHex, weight) {
  const [r1, g1, b1] = parseHex(baseHex)
  const [r2, g2, b2] = parseHex(tintHex)
  const w = Math.max(0, Math.min(1, weight))
  return toHex(r1 + (r2 - r1) * w, g1 + (g2 - g1) * w, b1 + (b2 - b1) * w)
}

function relativeLuminance(hex) {
  const rgb = parseHex(hex).map(v => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA)
  const l2 = relativeLuminance(hexB)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

function foreground(bgHex) {
  const blackContrast = contrastRatio(bgHex, '#111111')
  const whiteContrast = contrastRatio(bgHex, '#FFFFFF')
  return blackContrast > whiteContrast ? '#111111' : '#FFFFFF'
}

function ensureContainerInk(accentHex, containerBg, isDarkMode) {
  const candidate = isDarkMode
    ? mixHex('#FFFFFF', accentHex, 0.22)
    : mixHex('#12101A', accentHex, 0.58)
  if (contrastRatio(candidate, containerBg) >= 4.5) return candidate
  return isDarkMode ? '#FFFFFF' : '#111111'
}

function computeDesignSurfaces(style, dark, primary, secondary, accent) {
  if (style === 'md3') {
    // Official Material Design 3 / AOSP tonal surface, container, and outline roles
    return buildMaterial3SurfacesFromColors(primary, secondary, accent, dark)
  }

  // Windows 11 Fluent 2 surfaces
  if (dark) {
    const primaryContainer = mixHex('#202020', primary, 0.24)
    const secondaryContainer = mixHex('#202020', secondary, 0.22)
    return {
      'surface-ground': '#202020',
      'surface-card': '#2B2B2B',
      'surface-elevated': '#323232',
      'surface-100': '#2F2F2F',
      'surface-200': '#3B3B3B',
      'surface-300': '#515151',
      'surface-400': '#A0A0A0',
      'surface-500': '#CFCFCF',
      'text-color': '#F5F5F5',
      'text-color-secondary': '#B6B6B6',
      'border-color': '#3D3D3D',
      'primary-container': primaryContainer,
      'on-primary-container': ensureContainerInk(primary, primaryContainer, true),
      'secondary-container': secondaryContainer,
      'on-secondary-container': ensureContainerInk(secondary, secondaryContainer, true),
      'settings-input-bg': '#272727',
      'settings-input-text': '#F5F5F5',
      'settings-input-placeholder': '#9E9E9E',
    }
  }

  const primaryContainer = mixHex('#FFFFFF', primary, 0.11)
  const secondaryContainer = mixHex('#FFFFFF', secondary, 0.12)
  return {
    'surface-ground': '#F3F3F3',
    'surface-card': '#FFFFFF',
    'surface-elevated': '#FCFCFC',
    'surface-100': '#F7F7F7',
    'surface-200': '#EAEAEA',
    'surface-300': '#D2D2D2',
    'surface-400': '#616161',
    'surface-500': '#5C5C5C',
    'text-color': '#1A1A1A',
    'text-color-secondary': '#5C5C5C',
    'border-color': '#E4E4E4',
    'primary-container': primaryContainer,
    'on-primary-container': ensureContainerInk(primary, primaryContainer, false),
    'secondary-container': secondaryContainer,
    'on-secondary-container': ensureContainerInk(secondary, secondaryContainer, false),
    'settings-input-bg': '#FFFFFF',
    'settings-input-text': '#1A1A1A',
    'settings-input-placeholder': '#6E6E6E',
  }
}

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
  return {
    id: `wallpaper-${mode}`,
    name: 'Wallpaper',
    description: '',
    isDark: isDarkTheme,
    isWallpaperTheme: true,
    isFullMd3Scheme: true,
    orbColors: isDarkTheme
      ? (cand.orbDark || cand.darkSwatches)
      : (cand.orbLight || cand.swatches),
    colors: scheme,
  }
}

// ---------- derived ----------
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
  const hasWpLight = Boolean(availableThemes.value['wallpaper-light'])
  if (lightTheme.value === 'wallpaper-light') {
    return hasWpLight ? 'wallpaper-light' : (STYLE_DEFAULT_THEMES[uiStyle.value]?.light || DEFAULT_LIGHT_THEME)
  }
  if (!hasExplicitLightTheme.value) {
    if (uiStyle.value === 'md3' && hasWpLight && bg.md3UseWallpaperColor.value) {
      return 'wallpaper-light'
    }
    return STYLE_DEFAULT_THEMES[uiStyle.value]?.light || DEFAULT_LIGHT_THEME
  }
  return lightTheme.value
})

const effectiveDarkThemeId = computed(() => {
  const hasWpDark = Boolean(availableThemes.value['wallpaper-dark'])
  if (darkTheme.value === 'wallpaper-dark') {
    return hasWpDark ? 'wallpaper-dark' : (STYLE_DEFAULT_THEMES[uiStyle.value]?.dark || DEFAULT_DARK_THEME)
  }
  if (!hasExplicitDarkTheme.value) {
    if (uiStyle.value === 'md3' && hasWpDark && bg.md3UseWallpaperColor.value) {
      return 'wallpaper-dark'
    }
    return STYLE_DEFAULT_THEMES[uiStyle.value]?.dark || DEFAULT_DARK_THEME
  }
  return darkTheme.value
})

const activeThemeId = computed(() =>
  appliedIsDark.value ? effectiveDarkThemeId.value : effectiveLightThemeId.value
)

const isWallpaperDynamicActive = computed(() =>
  activeThemeId.value === 'wallpaper-light' || activeThemeId.value === 'wallpaper-dark'
)

const activeTheme = computed(() => {
  const id = activeThemeId.value
  return availableThemes.value[id]
    ?? THEMES[appliedIsDark.value ? DEFAULT_DARK_THEME : DEFAULT_LIGHT_THEME]
})

// ---------- core: write CSS vars, <meta>, & data-ui-style to :root ----------
let prevThemeId = null

function applyTheme() {
  if (typeof document === 'undefined') return

  // Sync background polarity BEFORE reading activeTheme so separate Light/Dark
  // wallpapers resolve their corresponding AOSP Monet palette atomically.
  const targetPolarity = appliedIsDark.value ? 'dark' : 'light'
  if (bg.activePolarity.value !== targetPolarity) {
    bg.activePolarity.value = targetPolarity
  }

  const theme = activeTheme.value
  const style = UI_STYLES[uiStyle.value] ? uiStyle.value : DEFAULT_UI_STYLE
  const root = document.documentElement

  root.dataset.uiStyle = style

  let metaScheme = document.querySelector('meta[name="color-scheme"]')
  if (!metaScheme) {
    metaScheme = document.createElement('meta')
    metaScheme.name = 'color-scheme'
    document.head.appendChild(metaScheme)
  }
  const resolvedScheme = theme.isDark ? 'dark' : 'light'
  metaScheme.setAttribute('content', resolvedScheme)
  root.style.colorScheme = resolvedScheme

  if (prevThemeId) root.classList.remove(`theme-${prevThemeId}`)
  root.classList.toggle('dark-mode', Boolean(theme.isDark))
  root.classList.add(`theme-${theme.id}`)
  prevThemeId = theme.id

  const primary = overrides.value['primary-color'] || theme.colors['primary-color']
  const secondary = overrides.value['secondary-color'] || theme.colors['secondary-color']
  const accent = overrides.value['accent-color'] || theme.colors['accent-color']

  const status = STATUS_COLORS[theme.isDark ? 'dark' : 'light']
  const hasManualOverrides = Object.keys(overrides.value).length > 0
  const baseSurfaces = (style === 'md3' && theme.isFullMd3Scheme && !hasManualOverrides)
    ? theme.colors
    : computeDesignSurfaces(style, theme.isDark, primary, secondary, accent)
  const surfaces = (hasManualOverrides || isWallpaperDynamicActive.value)
    ? baseSurfaces
    : { ...baseSurfaces, ...(theme.surfaceOverrides?.[style] || {}) }
  const tokens = {
    ...surfaces,
    'primary-color': primary,
    'secondary-color': secondary,
    'accent-color': accent,
    ...status,
    'focus-ring': theme.isDark ? mixHex('#FFFFFF', primary, 0.45) : primary,
    'on-primary': surfaces['on-primary'] || foreground(primary),
    'on-secondary': surfaces['on-secondary'] || foreground(secondary),
    'on-accent': surfaces['on-accent'] || foreground(accent),
    'on-danger': foreground(status['danger-color']),
    'on-success': foreground(status['success-color']),
  }

  for (const [key, value] of Object.entries(tokens)) {
    root.style.setProperty(`--${key}`, value)
  }

  bg.applyBackgroundVars({
    isDark: Boolean(theme.isDark),
    cardHex: tokens['surface-card'],
    baseTextHex: tokens['text-color'],
    baseSecondaryHex: tokens['text-color-secondary'],
    primaryHex: primary,
  })
  themeRevision.value += 1
}

// ---------- persistence ----------
function saveSettings() {
  if (suppressSave || typeof localStorage === 'undefined') return
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    uiStyle: uiStyle.value,
    colorMode: colorMode.value,
    scheduleLightStart: scheduleLightStart.value,
    scheduleDarkStart: scheduleDarkStart.value,
    isDark: isDark.value,
    fluentSurfaceTransparency: bg.surfaceTransparency.value,
    lightTheme: lightTheme.value,
    darkTheme: darkTheme.value,
    hasExplicitLightTheme: hasExplicitLightTheme.value,
    hasExplicitDarkTheme: hasExplicitDarkTheme.value,
    pageTransition: pageTransition.value,
    overrides: overrides.value,
    customThemes: customThemes.value,
  }))
}

watch(colorMode, syncScheduleTicker)

// Independent delayed polarity application (500ms, never bound to DOM animation events).
// When actively triggered by user click, reveals the new polarity through a crisp
// circular ripple expanding from the click coordinates.
watch(isDark, (nextDark) => {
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

// Immediate application for non-polarity changes (style, palette, wallpaper color, AOSP seed).
watch(
  [
    uiStyle,
    lightTheme,
    darkTheme,
    hasExplicitLightTheme,
    hasExplicitDarkTheme,
    overrides,
    customThemes,
    bg.separateWallpapers,
    bg.hasWallpaper,
    bg.extractedPalette,
    bg.selectedSeedIndex,
    bg.md3UseWallpaperColor,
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

// When a user clicks any wallpaper palette orb in WallpaperSettingsSection,
// activate the dedicated Wallpaper color scheme for the corresponding mode(s).
watch(
  () => bg.wallpaperColorApplyRequest.value.seq,
  (seq) => {
    if (!seq) return
    const slotKey = bg.wallpaperColorApplyRequest.value.slotKey || 'shared'
    overrides.value = {}
    bg.setMd3UseWallpaperColor(true)
    if (slotKey === 'light') {
      hasExplicitLightTheme.value = true
      lightTheme.value = 'wallpaper-light'
    } else if (slotKey === 'dark') {
      hasExplicitDarkTheme.value = true
      darkTheme.value = 'wallpaper-dark'
    } else {
      hasExplicitLightTheme.value = true
      hasExplicitDarkTheme.value = true
      lightTheme.value = 'wallpaper-light'
      darkTheme.value = 'wallpaper-dark'
    }
  }
)

// Do NOT write when only systemPrefersDark changes — keep colorMode === 'system' intact.
watch(
  [
    uiStyle,
    colorMode,
    scheduleLightStart,
    scheduleDarkStart,
    lightTheme,
    darkTheme,
    hasExplicitLightTheme,
    hasExplicitDarkTheme,
    overrides,
    customThemes,
    pageTransition,
  ],
  saveSettings
)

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
  return {
    id: `custom-${mode}`,
    name: saved.name,
    description: '',
    isDark: isDarkTheme,
    colors: { ...paletteOverrides(saved.colors) },
  }
}

export function useTheme() {
  const setUiStyle = (style) => {
    if (UI_STYLES[style]) uiStyle.value = style
  }

  const toggleUiStyle = () => {
    uiStyle.value = uiStyle.value === 'fluent' ? 'md3' : 'fluent'
  }

  const setColorMode = (mode, eventOrOrigin = null) => {
    if (!COLOR_MODES.has(mode)) return
    pendingRippleOrigin = extractRippleOrigin(eventOrOrigin)
    colorMode.value = mode
  }

  const setScheduleLightStart = (value) => {
    scheduleLightStart.value = normalizeTimeString(value, scheduleLightStart.value)
    nowMinutes.value = currentLocalMinutes()
  }

  const setScheduleDarkStart = (value) => {
    scheduleDarkStart.value = normalizeTimeString(value, scheduleDarkStart.value)
    nowMinutes.value = currentLocalMinutes()
  }

  const toggleDark = (eventOrOrigin = null) => {
    pendingRippleOrigin = extractRippleOrigin(eventOrOrigin)
    const target = isDark.value ? 'light' : 'dark'
    if (colorMode.value === 'schedule') {
      colorMode.value = target
      return
    }
    const systemMode = systemPrefersDark.value ? 'dark' : 'light'
    colorMode.value = target === systemMode ? 'system' : target
  }

  const setLightTheme = (id) => {
    const selected = availableThemes.value[id]
    if (selected && !selected.isDark) {
      bg.setMd3UseWallpaperColor(id === 'wallpaper-light')
      hasExplicitLightTheme.value = true
      lightTheme.value = id
    }
  }

  const setDarkTheme = (id) => {
    const selected = availableThemes.value[id]
    if (selected?.isDark) {
      bg.setMd3UseWallpaperColor(id === 'wallpaper-dark')
      hasExplicitDarkTheme.value = true
      darkTheme.value = id
    }
  }

  const enableWallpaperDynamicColor = (seedIndex = null, targetSlot = null) => {
    overrides.value = {}
    if (typeof seedIndex === 'number') {
      bg.setSelectedSeedIndex(seedIndex, targetSlot)
    }
    bg.setMd3UseWallpaperColor(true)
    if (targetSlot === 'light') {
      hasExplicitLightTheme.value = true
      lightTheme.value = 'wallpaper-light'
    } else if (targetSlot === 'dark') {
      hasExplicitDarkTheme.value = true
      darkTheme.value = 'wallpaper-dark'
    } else {
      hasExplicitLightTheme.value = true
      hasExplicitDarkTheme.value = true
      lightTheme.value = 'wallpaper-light'
      darkTheme.value = 'wallpaper-dark'
    }
  }

  const colorScheme = computed({
    get: () => effectiveLightThemeId.value,
    set: (v) => setLightTheme(v),
  })
  const setColorScheme = setLightTheme

  const setPageTransition = (v) => { pageTransition.value = v }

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
    overrides.value = {}
    if (uiStyle.value === 'md3') bg.setMd3UseWallpaperColor(false)
    customThemes.value = { ...customThemes.value, [mode]: normalized }
    if (mode === 'dark') {
      hasExplicitDarkTheme.value = true
      darkTheme.value = 'custom-dark'
    } else {
      hasExplicitLightTheme.value = true
      lightTheme.value = 'custom-light'
    }
    return true
  }

  return {
    // state
    uiStyle,
    uiStyles: UI_STYLES,
    colorMode,
    systemPrefersDark,
    scheduleLightStart,
    scheduleDarkStart,
    fluentOpacity: bg.surfaceTransparency,
    isDark,
    appliedIsDark,
    themeRevision,
    lightTheme: effectiveLightThemeId,
    darkTheme: effectiveDarkThemeId,
    colorScheme,
    activeThemeId,
    activeTheme,
    isWallpaperDynamicActive,
    pageTransition,
    overrides,
    customThemes,
    themes: availableThemes,

    // actions
    setUiStyle,
    toggleUiStyle,
    setColorMode,
    setScheduleLightStart,
    setScheduleDarkStart,
    previewFluentOpacity: bg.previewSurfaceTransparency,
    setFluentOpacity: bg.setSurfaceTransparency,
    toggleDark,
    setLightTheme,
    setDarkTheme,
    enableWallpaperDynamicColor,
    setColorScheme,
    setPageTransition,
    setOverride,
    clearOverrides,
    saveCustomTheme,
    applyTheme,
  }
}
