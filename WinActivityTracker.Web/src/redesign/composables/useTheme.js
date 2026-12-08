// Theme & Design-System Management Composable
// Manages dual UI design languages (Windows 11 Fluent 2 & Material Design 3),
// appearance modes ('system' | 'light' | 'dark' | 'schedule'), Fluent surface
// opacity, curated palettes, custom palettes, and scheduled Light/Dark switches.
// All surface tokens are resolved as concrete hex values so both CSS and
// ECharts Canvas rendering stay 100% synchronized.
import { ref, computed, watch } from 'vue'
import {
  THEMES,
  UI_STYLES,
  LEGACY_THEME_MAP,
  STATUS_COLORS,
  DEFAULT_UI_STYLE,
  DEFAULT_LIGHT_THEME,
  DEFAULT_DARK_THEME,
} from '../styles/theme.config.js'
import { REDESIGN_THEME_STORAGE_KEY } from '../../composables/useUiEdition.js'

const STORAGE_KEY = REDESIGN_THEME_STORAGE_KEY
const COLOR_MODES = new Set(['system', 'light', 'dark', 'schedule'])
const DEFAULT_LIGHT_START = '07:00'
const DEFAULT_DARK_START = '19:00'
// 默认背景透明度 0%（0% = 完全不透明/颜色最凸显，100% = 背景完全透明 + 亚克力毛玻璃）
const DEFAULT_FLUENT_TRANSPARENCY = 0

const ACRYLIC_NOISE_URI =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='128' height='128'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3CfeComponentTransfer%3E%3CfeFuncA type='linear' slope='0.032'/%3E%3C/feComponentTransfer%3E%3C/filter%3E%3Crect width='128' height='128' filter='url(%23n)'/%3E%3C/svg%3E")`

function clampTransparency(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return DEFAULT_FLUENT_TRANSPARENCY
  return Math.max(0, Math.min(100, Math.round(num)))
}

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
// 背景透明度 0..100 (%)：0% = 完全不透明（颜色最凸显），100% = 背景完全透明
const fluentOpacity = ref(DEFAULT_FLUENT_TRANSPARENCY)
const lightTheme = ref(DEFAULT_LIGHT_THEME)
const darkTheme = ref(DEFAULT_DARK_THEME)
const pageTransition = ref('slide')          // 'slide' | 'geometric'
const overrides = ref({})
const customThemes = ref({ light: null, dark: null })

const isDark = computed(() => {
  if (colorMode.value === 'system') return systemPrefersDark.value
  if (colorMode.value === 'schedule') {
    return isScheduledDarkAt(nowMinutes.value, scheduleLightStart.value, scheduleDarkStart.value)
  }
  return colorMode.value === 'dark'
})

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
  if (THEMES[mapped] || mapped === 'custom-light' || mapped === 'custom-dark') return mapped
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
    if (s.fluentSurfaceTransparency !== undefined && Number.isFinite(Number(s.fluentSurfaceTransparency))) {
      fluentOpacity.value = clampTransparency(s.fluentSurfaceTransparency)
    } else {
      fluentOpacity.value = DEFAULT_FLUENT_TRANSPARENCY
    }
    lightTheme.value = resolveThemeId(s.lightTheme, DEFAULT_LIGHT_THEME)
    darkTheme.value = resolveThemeId(s.darkTheme, DEFAULT_DARK_THEME)
    pageTransition.value = s.pageTransition ?? 'slide'
    overrides.value = s.autoColor ? {} : (s.overrides ?? {})
    customThemes.value = normalizeCustomThemes(s.customThemes)
    const legacyPalette = normalizePalette(s.customPalette)
    if (!customThemes.value.light && legacyPalette) {
      customThemes.value = { ...customThemes.value, light: { name: 'Custom', colors: legacyPalette } }
    }
  } catch (e) {
    console.warn('Failed to parse theme settings:', e)
  }
}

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
      hydrateFromStorage(event.newValue)
      syncScheduleTicker()
      applyTheme()
      suppressSave = false
    }
  })
}

let suppressSave = false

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

function computeDesignSurfaces(style, dark, primary, secondary) {
  if (style === 'md3') {
    if (dark) {
      const primaryContainer = mixHex('#201D2A', primary, 0.34)
      const secondaryContainer = mixHex('#201D2A', secondary, 0.30)
      return {
        'surface-ground': mixHex('#131317', primary, 0.055),
        'surface-card': mixHex('#1C1B22', primary, 0.085),
        'surface-elevated': mixHex('#25242D', primary, 0.115),
        'surface-100': mixHex('#222129', primary, 0.105),
        'surface-200': mixHex('#2C2B35', primary, 0.13),
        'surface-300': mixHex('#444250', primary, 0.16),
        'surface-400': '#ABA6B5',
        'surface-500': '#C9C4D0',
        'text-color': '#E7E1E8',
        'text-color-secondary': '#C8C3CE',
        'border-color': mixHex('#494552', primary, 0.18),
        'primary-container': primaryContainer,
        'on-primary-container': ensureContainerInk(primary, primaryContainer, true),
        'secondary-container': secondaryContainer,
        'on-secondary-container': ensureContainerInk(secondary, secondaryContainer, true),
        'settings-input-bg': mixHex('#212028', primary, 0.10),
        'settings-input-text': '#E7E1E8',
        'settings-input-placeholder': '#A39EAD',
      }
    }
    const primaryContainer = mixHex('#FFFFFF', primary, 0.17)
    const secondaryContainer = mixHex('#FFFFFF', secondary, 0.18)
    // Material Design 3 浅色模式采用纯白画布，由柔和色调的 Surface Container 卡片建立层次
    return {
      'surface-ground': '#FFFFFF',
      'surface-card': mixHex('#F7F7F9', primary, 0.032),
      'surface-elevated': '#FFFFFF',
      'surface-100': mixHex('#EFEFF3', primary, 0.045),
      'surface-200': mixHex('#E6E6EC', primary, 0.065),
      'surface-300': mixHex('#CACAD4', primary, 0.09),
      'surface-400': '#686372',
      'surface-500': '#49454F',
      'text-color': '#1C1B1F',
      'text-color-secondary': '#49454F',
      'border-color': mixHex('#D4D4DC', primary, 0.10),
      'primary-container': primaryContainer,
      'on-primary-container': ensureContainerInk(primary, primaryContainer, false),
      'secondary-container': secondaryContainer,
      'on-secondary-container': ensureContainerInk(secondary, secondaryContainer, false),
      'settings-input-bg': '#FFFFFF',
      'settings-input-text': '#1C1B1F',
      'settings-input-placeholder': '#6E6A77',
    }
  }

  // Windows 11 Fluent 2 surfaces (Mica + Layer Fill hierarchy)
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

// ---------- derived ----------
const activeThemeId = computed(() =>
  isDark.value ? darkTheme.value : lightTheme.value
)

const availableThemes = computed(() => {
  const result = { ...THEMES }
  if (customThemes.value.light) result['custom-light'] = customThemeDefinition('light', customThemes.value.light)
  if (customThemes.value.dark) result['custom-dark'] = customThemeDefinition('dark', customThemes.value.dark)
  return result
})

const activeTheme = computed(() =>
  availableThemes.value[activeThemeId.value]
  ?? THEMES[isDark.value ? DEFAULT_DARK_THEME : DEFAULT_LIGHT_THEME]
)

// ---------- core: write CSS vars, <meta>, & data-ui-style to :root ----------
let prevThemeId = null
let opacityRafId = 0
let pendingOpacity = null

function computeOpacityTokens(value, dark = isDark.value) {
  const num = Number(value)
  // 透明度 0% -> 背景不透明度 100%（完全实心，颜色最凸显）；透明度 100% -> 背景不透明度 0%（纯透明毛玻璃）
  const transparency = Number.isFinite(num) ? Math.max(0, Math.min(100, num)) : DEFAULT_FLUENT_TRANSPARENCY
  const fillAlpha = Math.max(0, Math.min(100, 100 - transparency))
  const isOpaque = transparency < 0.5
  const flyoutAlpha = isOpaque ? 100 : Math.round(82 + (fillAlpha / 100) * 18)
  const controlAlpha = isOpaque ? 100 : Math.round(70 + (fillAlpha / 100) * 30)
  const cardBlurPx = isOpaque ? 0 : Math.round(14 + (transparency / 100) * 14)
  const navBlurPx = isOpaque ? 0 : Math.round(24 + (transparency / 100) * 16)
  const flyoutBlurPx = isOpaque ? 0 : Math.round(26 + (transparency / 100) * 16)
  const cardLuma = dark ? 'brightness(94%)' : 'brightness(103%)'
  const navLuma = dark ? 'brightness(92%)' : 'brightness(104%)'
  return {
    'fluent-card-alpha': `${fillAlpha}%`,
    'fluent-nav-alpha': `${fillAlpha}%`,
    'fluent-flyout-alpha': `${flyoutAlpha}%`,
    'fluent-control-alpha': `${controlAlpha}%`,
    'fluent-card-blur': `${cardBlurPx}px`,
    'fluent-nav-blur': `${navBlurPx}px`,
    'fluent-flyout-blur': `${flyoutBlurPx}px`,
    'fluent-card-blur-filter': isOpaque ? 'none' : `blur(${cardBlurPx}px) saturate(145%) ${cardLuma}`,
    'fluent-nav-blur-filter': isOpaque ? 'none' : `blur(${navBlurPx}px) saturate(165%) ${navLuma}`,
    'fluent-flyout-blur-filter': isOpaque ? 'none' : `blur(${flyoutBlurPx}px) saturate(170%) ${navLuma}`,
    'fluent-acrylic-noise': isOpaque ? 'none' : ACRYLIC_NOISE_URI,
  }
}

function applyOpacityVars(value) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  for (const [key, val] of Object.entries(computeOpacityTokens(value, activeTheme.value.isDark))) {
    root.style.setProperty(`--${key}`, val)
  }
}

function applyTheme() {
  if (typeof document === 'undefined') return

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

  const transparency = clampTransparency(fluentOpacity.value)
  const status = STATUS_COLORS[theme.isDark ? 'dark' : 'light']
  const baseSurfaces = computeDesignSurfaces(style, theme.isDark, primary, secondary)
  // 预设主题可为 Fluent / MD3 提供专属表面微调（如画廊纯白底色）；若用户手动覆盖了配色则回归动态推导
  const surfaces = Object.keys(overrides.value).length
    ? baseSurfaces
    : { ...baseSurfaces, ...(theme.surfaceOverrides?.[style] || {}) }
  const tokens = {
    ...surfaces,
    'primary-color': primary,
    'secondary-color': secondary,
    'accent-color': accent,
    ...status,
    'focus-ring': theme.isDark ? mixHex('#FFFFFF', primary, 0.45) : primary,
    'on-primary': foreground(primary),
    'on-secondary': foreground(secondary),
    'on-accent': foreground(accent),
    'on-danger': foreground(status['danger-color']),
    'on-success': foreground(status['success-color']),
    ...computeOpacityTokens(transparency, Boolean(theme.isDark)),
  }

  for (const [key, value] of Object.entries(tokens)) {
    root.style.setProperty(`--${key}`, value)
  }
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
    fluentSurfaceTransparency: fluentOpacity.value,
    lightTheme: lightTheme.value,
    darkTheme: darkTheme.value,
    pageTransition: pageTransition.value,
    overrides: overrides.value,
    customThemes: customThemes.value,
  }))
}

watch(colorMode, syncScheduleTicker)

watch([uiStyle, colorMode, systemPrefersDark, nowMinutes, scheduleLightStart, scheduleDarkStart, fluentOpacity, lightTheme, darkTheme, overrides, customThemes], () => {
  applyTheme()
})

// Do NOT write when only systemPrefersDark changes — keep colorMode === 'system' intact.
watch([uiStyle, colorMode, scheduleLightStart, scheduleDarkStart, fluentOpacity, lightTheme, darkTheme, overrides, customThemes, pageTransition], saveSettings)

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

  const setColorMode = (mode) => {
    if (COLOR_MODES.has(mode)) colorMode.value = mode
  }

  const setScheduleLightStart = (value) => {
    scheduleLightStart.value = normalizeTimeString(value, scheduleLightStart.value)
    nowMinutes.value = currentLocalMinutes()
  }

  const setScheduleDarkStart = (value) => {
    scheduleDarkStart.value = normalizeTimeString(value, scheduleDarkStart.value)
    nowMinutes.value = currentLocalMinutes()
  }

  // Two-state header quick toggle: flips rendered appearance; exits schedule mode
  // if active, or returns to 'system' when target matches current OS preference.
  const toggleDark = () => {
    const target = isDark.value ? 'light' : 'dark'
    if (colorMode.value === 'schedule') {
      colorMode.value = target
      return
    }
    const systemMode = systemPrefersDark.value ? 'dark' : 'light'
    colorMode.value = target === systemMode ? 'system' : target
  }

  const previewFluentOpacity = (value) => {
    pendingOpacity = value
    if (opacityRafId || typeof window === 'undefined') return
    opacityRafId = window.requestAnimationFrame(() => {
      opacityRafId = 0
      if (pendingOpacity !== null) {
        applyOpacityVars(pendingOpacity)
        pendingOpacity = null
      }
    })
  }

  const setFluentOpacity = (value) => {
    if (opacityRafId && typeof window !== 'undefined') {
      window.cancelAnimationFrame(opacityRafId)
      opacityRafId = 0
    }
    pendingOpacity = null
    const clamped = clampTransparency(value)
    fluentOpacity.value = clamped
    // 即使拖拽起点与终点四舍五入后相同（不触发 watcher），也强制同步回最终整数样式
    applyOpacityVars(clamped)
  }

  const setLightTheme = (id) => {
    const selected = availableThemes.value[id]
    if (selected && !selected.isDark) lightTheme.value = id
  }

  const setDarkTheme = (id) => {
    const selected = availableThemes.value[id]
    if (selected?.isDark) darkTheme.value = id
  }

  const colorScheme = computed({
    get: () => lightTheme.value,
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
    customThemes.value = { ...customThemes.value, [mode]: normalized }
    if (mode === 'dark') {
      darkTheme.value = 'custom-dark'
    } else {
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
    fluentOpacity,
    isDark,
    lightTheme,
    darkTheme,
    colorScheme,
    activeThemeId,
    activeTheme,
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
    previewFluentOpacity,
    setFluentOpacity,
    toggleDark,
    setLightTheme,
    setDarkTheme,
    setColorScheme,
    setPageTransition,
    setOverride,
    clearOverrides,
    saveCustomTheme,
    applyTheme,
  }
}
