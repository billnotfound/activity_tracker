import { computed, onBeforeUnmount, reactive, watch } from 'vue'
import { THEME_I18N_KEYS } from '../styles/theme.config.js'
import { useBackground } from '../../composables/useBackground.js'

const FALLBACK_COLORS = {
  light: ['#0067C0', '#0F7B6C', '#744DA9'],
  dark: ['#60CDFF', '#6CCB5F', '#C3A6FF'],
}

export function useSettingsTheme(theme) {
  const bg = useBackground()
  const uiStyle = computed(() => theme.uiStyle.value)
  const colorMode = computed(() => theme.colorMode.value)
  const systemPrefersDark = computed(() => theme.systemPrefersDark.value)
  const fluentOpacity = computed(() => theme.fluentOpacity.value)
  const isDark = computed(() => theme.isDark.value)
  const appliedIsDark = computed(() => theme.appliedIsDark.value)
  const isScheduled = computed(() => colorMode.value === 'schedule')
  const scheduleLightStart = computed(() => theme.scheduleLightStart.value)
  const scheduleDarkStart = computed(() => theme.scheduleDarkStart.value)
  const lightTheme = computed(() => theme.lightTheme.value)
  const darkTheme = computed(() => theme.darkTheme.value)
  const isWallpaperDynamicActive = computed(() => theme.isWallpaperDynamicActive.value)
  const hasWallpaper = computed(() => bg.hasWallpaper.value)
  const extractedPalette = computed(() => bg.extractedPalette.value)
  const pageTransition = computed(() => theme.pageTransition.value)
  const customColorKeys = ['primary', 'secondary', 'accent']
  const openCustomPalettes = reactive({ light: false, dark: false })
  const customDrafts = reactive({
    light: {
      name: theme.customThemes.value.light?.name || '',
      colors: [...(theme.customThemes.value.light?.colors || FALLBACK_COLORS.light)],
    },
    dark: {
      name: theme.customThemes.value.dark?.name || '',
      colors: [...(theme.customThemes.value.dark?.colors || FALLBACK_COLORS.dark)],
    },
  })
  const customSaved = reactive({ light: false, dark: false })
  const customPaletteTimers = { light: null, dark: null }
  const languages = [
    { code: 'zh-CN', name: '中文' },
    { code: 'en-US', name: 'English' },
  ]
  const lightThemes = computed(() => Object.values(theme.themes.value).filter(item => !item.isDark))
  const darkThemes = computed(() => Object.values(theme.themes.value).filter(item => item.isDark))
  const visiblePaletteModes = computed(() =>
    (colorMode.value === 'system' || colorMode.value === 'schedule') ? ['light', 'dark'] : [colorMode.value]
  )

  const activeSemanticColors = computed(() => {
    const tColors = theme.activeTheme.value?.colors || {}
    return {
      primary: theme.overrides.value['primary-color'] || tColors['primary-color'] || '#0067C0',
      secondary: theme.overrides.value['secondary-color'] || tColors['secondary-color'] || '#0F7B6C',
      accent: theme.overrides.value['accent-color'] || tColors['accent-color'] || '#744DA9',
    }
  })

  watch(colorMode, (mode) => {
    if (mode === 'light') openCustomPalettes.dark = false
    else if (mode === 'dark') openCustomPalettes.light = false
  })

  function themeLabel(selected, tFn) {
    const key = THEME_I18N_KEYS[selected.id]
    if (key && typeof tFn === 'function') {
      const localized = tFn(key)
      if (localized && localized !== key) return localized
    }
    return selected.name
  }

  function slotKeyForMode(mode) {
    return bg.separateWallpapers.value ? mode : 'shared'
  }

  function wallpaperCandidatesForMode(mode) {
    const state = bg.getSlotState(slotKeyForMode(mode))
    return state.hasWallpaper ? state.candidates : []
  }

  function selectedWallpaperSeedForMode(mode) {
    const state = bg.getSlotState(slotKeyForMode(mode))
    return state.selectedSeedIndex || 0
  }

  function isWallpaperModeSelected(mode) {
    return mode === 'dark' ? darkTheme.value === 'wallpaper-dark' : lightTheme.value === 'wallpaper-light'
  }

  function isWallpaperCandidateActive(mode, idx) {
    return isWallpaperModeSelected(mode) && selectedWallpaperSeedForMode(mode) === idx
  }

  function candidateOrbColors(candidate, mode) {
    if (!candidate) return FALLBACK_COLORS[mode] || FALLBACK_COLORS.light
    return mode === 'dark'
      ? (candidate.orbDark || candidate.darkSwatches || FALLBACK_COLORS.dark)
      : (candidate.orbLight || candidate.swatches || FALLBACK_COLORS.light)
  }

  function selectWallpaperCandidate(idx, mode) {
    theme.enableWallpaperDynamicColor(idx, slotKeyForMode(mode))
  }

  function selectTheme(selected) {
    theme.clearOverrides()
    if (selected.isDark) {
      theme.setDarkTheme(selected.id)
    } else {
      theme.setLightTheme(selected.id)
    }
  }

  function selectWallpaperDynamic() {
    theme.enableWallpaperDynamicColor()
  }

  function themePreviewColors(selected) {
    if (Array.isArray(selected.orbColors) && selected.orbColors.length === 3) {
      return selected.orbColors
    }
    const colors = selected.colors
    return [colors['primary-color'], colors['secondary-color'], colors['accent-color']]
  }

  function wallpaperPreviewColors(mode) {
    const list = wallpaperCandidatesForMode(mode)
    const idx = selectedWallpaperSeedForMode(mode)
    return candidateOrbColors(list[idx] || list[0], mode)
  }

  function customDraftValid(mode) {
    const draft = customDrafts[mode]
    return Boolean(draft.name.trim())
      && draft.colors.length === 3
      && draft.colors.every(color => /^#[0-9a-f]{6}$/i.test(color))
  }

  function customPreview(mode) {
    const colors = customDrafts[mode].colors
    return colors.every(color => /^#[0-9a-f]{6}$/i.test(color)) ? colors : FALLBACK_COLORS[mode]
  }

  function saveCustomScheme(mode) {
    if (!customDraftValid(mode)) return
    const draft = customDrafts[mode]
    const colors = draft.colors.map(color => color.toUpperCase())
    if (!theme.saveCustomTheme(mode, draft.name, colors)) return
    draft.colors = colors
    customSaved[mode] = true
    clearTimeout(customPaletteTimers[mode])
    customPaletteTimers[mode] = setTimeout(() => { customSaved[mode] = false }, 1400)
  }

  onBeforeUnmount(() => {
    clearTimeout(customPaletteTimers.light)
    clearTimeout(customPaletteTimers.dark)
  })

  return {
    uiStyle,
    colorMode,
    systemPrefersDark,
    fluentOpacity,
    isDark,
    appliedIsDark,
    isScheduled,
    scheduleLightStart,
    scheduleDarkStart,
    lightTheme,
    darkTheme,
    isWallpaperDynamicActive,
    hasWallpaper,
    extractedPalette,
    activeSemanticColors,
    pageTransition,
    customColorKeys,
    openCustomPalettes,
    customDrafts,
    customSaved,
    languages,
    lightThemes,
    darkThemes,
    visiblePaletteModes,
    themeLabel,
    wallpaperCandidatesForMode,
    selectedWallpaperSeedForMode,
    isWallpaperModeSelected,
    isWallpaperCandidateActive,
    candidateOrbColors,
    selectWallpaperCandidate,
    selectTheme,
    selectWallpaperDynamic,
    themePreviewColors,
    wallpaperPreviewColors,
    customDraftValid,
    customPreview,
    saveCustomScheme,
  }
}
