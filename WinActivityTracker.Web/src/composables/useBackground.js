// Shared custom wallpaper & surface/element transparency composable.
// Works identically across all three UI styles (Classic, Fluent 2, Material 3).
// Supports either one shared wallpaper or separate wallpapers for Light and Dark modes,
// plus per-wallpaper AOSP Material You multi-seed palette selection.
// Large image binaries live in IndexedDB so localStorage never overflows.
import { ref, reactive, computed, watch } from 'vue'
import {
  contrastRatioLuminance,
  extractWallpaperPalette,
  normalizeWallpaperPalette,
  parseHex,
  relativeLuminanceRgb,
} from '../utils/wallpaperPalette.js'
import { REDESIGN_THEME_STORAGE_KEY } from './useUiEdition.js'

export const BACKGROUND_META_KEY = 'wta-custom-background-v1'
const DB_NAME = 'wta-appearance-db'
const DB_VERSION = 1
const STORE_NAME = 'assets'
const MAX_IMAGE_BYTES = 25 * 1024 * 1024

const SLOT_KEYS = ['shared', 'light', 'dark']
const SLOT_IDB_KEYS = {
  shared: 'custom-wallpaper',
  light: 'custom-wallpaper-light',
  dark: 'custom-wallpaper-dark',
}

const ACRYLIC_NOISE_URI =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='128' height='128'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3CfeComponentTransfer%3E%3CfeFuncA type='linear' slope='0.03'/%3E%3C/feComponentTransfer%3E%3C/filter%3E%3Crect width='128' height='128' filter='url(%23n)'/%3E%3C/svg%3E")`

function createEmptySlot() {
  return {
    hasWallpaper: false,
    wallpaperName: '',
    sourceKind: 'custom', // 'custom' | 'desktop' | 'workerw-live'
    liveDesktopSync: false,
    extractedPalette: null,
    selectedSeedIndex: 0,
  }
}

function clampInt(val, min, max, fallback) {
  const n = Number(val)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

function normalizeSlotKey(slotKey) {
  return SLOT_IDB_KEYS[slotKey] ? slotKey : 'shared'
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'))
  })
}

async function idbGet(key) {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => resolve(req.result ?? null)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

async function idbSet(key, value) {
  const db = await openDb()
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

async function idbDelete(key) {
  const db = await openDb()
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

// ---------- reactive singleton state ----------
const separateWallpapers = ref(false)
const activePolarity = ref(
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark-mode')
    ? 'dark'
    : 'light'
)

const slots = reactive({
  shared: createEmptySlot(),
  light: createEmptySlot(),
  dark: createEmptySlot(),
})

const slotUrls = reactive({
  shared: '',
  light: '',
  dark: '',
})

const wallpaperBlur = ref(6)          // 0..30 px
const wallpaperDimLight = ref(10)     // 0..75 % (independent Light mode dimming scrim)
const wallpaperDimDark = ref(28)      // 0..75 % (independent Dark mode dimming scrim)
const surfaceTransparency = ref(0)    // 0..100 %
const elementTransparency = ref(0)    // 0..100 %
const acrylicTransparency = ref(0)    // 0..100 % (independent Acrylic navbar/flyout/frost transparency)
const md3UseWallpaperColor = ref(true)
const desktopWindowSync = ref(false)
const inferredWindowLayout = ref(null)
const wallpaperColorApplyRequest = ref({ seq: 0, slotKey: 'shared' })
const backgroundRevision = ref(0)
const liveSyncState = reactive({
  status: 'off', // 'off' | 'connecting' | 'streaming' | 'static' | 'paused-idle' | 'paused-hidden'
  fps: 0,
})
const uploading = ref(false)
const uploadError = ref('')

// Remembers the active theme's base surface & text colors so dragging transparency
// or dimming sliders can recompute adaptive text readability live without re-running applyTheme().
const lastThemeBase = {
  isDark: false,
  cardHex: '#FFFFFF',
  baseTextHex: '#1A1A1A',
  baseSecondaryHex: '#5C5C5C',
  primaryHex: '#0067C0',
}
let savedOnContainerBeforeFlip = null

const objectUrls = { shared: null, light: null, dark: null }
const slotEtags = { shared: '', light: '', dark: '' }
const slotLastIdbSaveAt = { shared: 0, light: 0, dark: 0 }
const slotLastPaletteCheckAt = { shared: 0, light: 0, dark: 0 }
let liveSyncInFlight = false
let hydratedBlobs = false
let suppressSave = false
let previewRaf = 0
let pendingPreview = null

function revokeSlotUrl(slotKey) {
  if (objectUrls[slotKey]) {
    URL.revokeObjectURL(objectUrls[slotKey])
    objectUrls[slotKey] = null
  }
  slotUrls[slotKey] = ''
}

function setSlotUrlFromBlob(slotKey, blob) {
  revokeSlotUrl(slotKey)
  if (blob instanceof Blob) {
    const url = URL.createObjectURL(blob)
    objectUrls[slotKey] = url
    slotUrls[slotKey] = url
  }
}

function hydrateSlotMeta(rawSlot) {
  if (!rawSlot || typeof rawSlot !== 'object') return createEmptySlot()
  const palette = normalizeWallpaperPalette(rawSlot.extractedPalette)
  const count = palette?.candidates?.length || 1
  const sourceKind = String(rawSlot.sourceKind || 'custom')
  const isDesktop = sourceKind === 'desktop' || sourceKind === 'workerw-live'
  return {
    hasWallpaper: Boolean(rawSlot.hasWallpaper),
    wallpaperName: String(rawSlot.wallpaperName || ''),
    sourceKind,
    liveDesktopSync: isDesktop ? Boolean(rawSlot.liveDesktopSync) : false,
    extractedPalette: palette,
    selectedSeedIndex: clampInt(rawSlot.selectedSeedIndex, 0, Math.max(0, count - 1), 0),
  }
}

function hydrateMeta() {
  if (typeof localStorage === 'undefined') return
  try {
    const raw = localStorage.getItem(BACKGROUND_META_KEY)
    if (raw) {
      const meta = JSON.parse(raw)
      separateWallpapers.value = Boolean(meta.separateWallpapers)
      wallpaperBlur.value = clampInt(meta.wallpaperBlur, 0, 30, 6)
      const legacyDim = Number.isFinite(Number(meta.wallpaperDim)) ? clampInt(meta.wallpaperDim, 0, 75, 18) : null
      wallpaperDimLight.value = Number.isFinite(Number(meta.wallpaperDimLight))
        ? clampInt(meta.wallpaperDimLight, 0, 75, 10)
        : (legacyDim ?? 10)
      wallpaperDimDark.value = Number.isFinite(Number(meta.wallpaperDimDark))
        ? clampInt(meta.wallpaperDimDark, 0, 75, 28)
        : (legacyDim ?? 28)
      surfaceTransparency.value = clampInt(meta.surfaceTransparency, 0, 100, 0)
      elementTransparency.value = clampInt(meta.elementTransparency, 0, 100, 0)
      acrylicTransparency.value = Number.isFinite(Number(meta.acrylicTransparency))
        ? clampInt(meta.acrylicTransparency, 0, 100, 0)
        : surfaceTransparency.value
      md3UseWallpaperColor.value = meta.md3UseWallpaperColor !== false
      desktopWindowSync.value = Boolean(meta.desktopWindowSync)

      if (meta.slots && typeof meta.slots === 'object') {
        for (const key of SLOT_KEYS) {
          Object.assign(slots[key], hydrateSlotMeta(meta.slots[key]))
        }
      } else {
        // Migrate v1 single-wallpaper metadata into the shared slot seamlessly
        Object.assign(slots.shared, hydrateSlotMeta({
          hasWallpaper: meta.hasWallpaper,
          wallpaperName: meta.wallpaperName,
          sourceKind: meta.sourceKind || 'custom',
          extractedPalette: meta.extractedPalette,
          selectedSeedIndex: meta.selectedSeedIndex || 0,
        }))
        Object.assign(slots.light, createEmptySlot())
        Object.assign(slots.dark, createEmptySlot())
      }
      return
    }

    // One-time migration from legacy Fluent-only transparency slider
    const legacyRaw = localStorage.getItem(REDESIGN_THEME_STORAGE_KEY)
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw)
      if (legacy && Number.isFinite(Number(legacy.fluentSurfaceTransparency))) {
        surfaceTransparency.value = clampInt(legacy.fluentSurfaceTransparency, 0, 100, 0)
        elementTransparency.value = Math.round(surfaceTransparency.value * 0.5)
        acrylicTransparency.value = surfaceTransparency.value
      }
    }
  } catch (e) {
    console.warn('Failed to load background metadata:', e)
  }
}

// Active slot derived from separateWallpapers + activePolarity
const activeSlotKey = computed(() => (separateWallpapers.value ? activePolarity.value : 'shared'))
const activeSlot = computed(() => slots[activeSlotKey.value])
const hasWallpaper = computed(() => Boolean(activeSlot.value.hasWallpaper))
const wallpaperName = computed(() => activeSlot.value.wallpaperName)
const wallpaperSourceKind = computed(() => activeSlot.value.sourceKind || 'custom')
const liveDesktopSync = computed(() => Boolean(activeSlot.value.liveDesktopSync))
const wallpaperUrl = computed(() => slotUrls[activeSlotKey.value] || '')
const wallpaperDim = computed(() => (activePolarity.value === 'dark' ? wallpaperDimDark.value : wallpaperDimLight.value))
const extractedPalette = computed(() => activeSlot.value.extractedPalette)
const selectedSeedIndex = computed(() => activeSlot.value.selectedSeedIndex || 0)
const extractedCandidates = computed(() => extractedPalette.value?.candidates || [])
const activeExtractedCandidate = computed(() => {
  const list = extractedCandidates.value
  if (!list.length) return null
  const idx = clampInt(selectedSeedIndex.value, 0, list.length - 1, 0)
  return list[idx] || list[0]
})

function serializeSlot(slot) {
  return {
    hasWallpaper: Boolean(slot.hasWallpaper),
    wallpaperName: String(slot.wallpaperName || ''),
    sourceKind: String(slot.sourceKind || 'custom'),
    liveDesktopSync: Boolean(slot.liveDesktopSync),
    extractedPalette: slot.extractedPalette,
    selectedSeedIndex: clampInt(slot.selectedSeedIndex, 0, 15, 0),
  }
}

function saveMeta() {
  if (suppressSave || typeof localStorage === 'undefined') return
  try {
    const active = activeSlot.value
    localStorage.setItem(BACKGROUND_META_KEY, JSON.stringify({
      version: 2,
      separateWallpapers: separateWallpapers.value,
      // Top-level mirrors of active slot for fast pre-paint script compatibility
      hasWallpaper: Boolean(active.hasWallpaper),
      wallpaperName: active.wallpaperName,
      wallpaperBlur: wallpaperBlur.value,
      wallpaperDim: wallpaperDim.value,
      wallpaperDimLight: wallpaperDimLight.value,
      wallpaperDimDark: wallpaperDimDark.value,
      surfaceTransparency: surfaceTransparency.value,
      elementTransparency: elementTransparency.value,
      acrylicTransparency: acrylicTransparency.value,
      md3UseWallpaperColor: md3UseWallpaperColor.value,
      desktopWindowSync: desktopWindowSync.value,
      slots: {
        shared: serializeSlot(slots.shared),
        light: serializeSlot(slots.light),
        dark: serializeSlot(slots.dark),
      },
    }))
  } catch (e) {
    console.warn('Failed to persist background metadata:', e)
  }
}

async function hydrateSlotBlob(slotKey) {
  const slot = slots[slotKey]
  if (!slot.hasWallpaper) {
    revokeSlotUrl(slotKey)
    return
  }
  try {
    const blob = await idbGet(SLOT_IDB_KEYS[slotKey])
    if (blob instanceof Blob) {
      setSlotUrlFromBlob(slotKey, blob)
      // Upgrade missing, v1, or metrics-less palettes to full 4-option AOSP candidates + luminance metrics
      if (!slot.extractedPalette || slot.extractedPalette.version !== 2 || !slot.extractedPalette.metrics) {
        try {
          slot.extractedPalette = await extractWallpaperPalette(blob)
          slot.selectedSeedIndex = clampInt(
            slot.selectedSeedIndex,
            0,
            Math.max(0, (slot.extractedPalette?.candidates?.length || 1) - 1),
            0,
          )
        } catch {
          slot.extractedPalette = normalizeWallpaperPalette(slot.extractedPalette)
        }
      }
    } else {
      slot.hasWallpaper = false
      slot.wallpaperName = ''
      slot.extractedPalette = null
      slot.selectedSeedIndex = 0
      revokeSlotUrl(slotKey)
    }
  } catch (e) {
    console.warn(`Failed to restore ${slotKey} wallpaper from IndexedDB:`, e)
  }
}

export async function loadWallpaperBlob(force = false) {
  if ((hydratedBlobs && !force) || typeof indexedDB === 'undefined') return
  hydratedBlobs = true
  await Promise.all(SLOT_KEYS.map(hydrateSlotBlob))
  saveMeta()
  applyBackgroundVars()
}

function mixHexRgb(hexA, hexB, t) {
  const [r1, g1, b1] = parseHex(hexA)
  const [r2, g2, b2] = parseHex(hexB)
  const w = Math.max(0, Math.min(1, t))
  return '#' + [
    r1 + (r2 - r1) * w,
    g1 + (g2 - g1) * w,
    b1 + (b2 - b1) * w,
  ].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase()
}

function readableInkOnLum(accentHex, bgLum, targetInkHex) {
  const [fr, fg, fb] = parseHex(accentHex)
  const [tr, tg, tb] = parseHex(targetInkHex)
  for (let step = 0; step <= 20; step++) {
    const t = step / 20
    const r = Math.round(fr + (tr - fr) * t)
    const g = Math.round(fg + (tg - fg) * t)
    const b = Math.round(fb + (tb - fb) * t)
    if (contrastRatioLuminance(relativeLuminanceRgb(r, g, b), bgLum) >= 4.5) {
      return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()
    }
  }
  return targetInkHex
}

function makeTextHalo(isLightInk, strength) {
  const s = Math.max(0, Math.min(1, strength))
  if (s < 0.05) return 'none'
  const rgb = isLightInk ? '0, 0, 0' : '255, 255, 255'
  const a1 = (s * 0.88).toFixed(2)
  const a2 = (s * 0.62).toFixed(2)
  const a3 = (s * 0.42).toFixed(2)
  return `0 0 1px rgba(${rgb}, ${a1}), 0 1px 2.5px rgba(${rgb}, ${a2}), 0 0 8px rgba(${rgb}, ${a3})`
}

export function computeAdaptiveTextTokens({
  hasWallpaper: wpActive = false,
  isDark = false,
  surfaceTr = 0,
  elementTr = 0,
  acrylicTr = 0,
  wallpaperDimPct = 18,
  metrics = null,
  cardHex = null,
  baseTextHex = null,
  baseSecondaryHex = null,
  primaryHex = null,
}) {
  const fallbackCard = cardHex || (isDark ? '#2B2B2B' : '#FFFFFF')
  const fallbackText = baseTextHex || (isDark ? '#F5F5F5' : '#1A1A1A')
  const fallbackSecondary = baseSecondaryHex || (isDark ? '#B6B6B6' : '#5C5C5C')
  const fallbackPrimary = primaryHex || (isDark ? '#60CDFF' : '#0067C0')

  if (!wpActive) {
    return {
      readableMode: 'off',
      textColor: fallbackText,
      secondaryTextColor: fallbackSecondary,
      bareTextColor: fallbackText,
      bareSecondaryColor: fallbackSecondary,
      textShadow: 'none',
      bareTextShadow: 'none',
      chartStrokeColor: 'transparent',
      chartStrokeWidth: '0',
      primaryInk: null,
      effectiveCardLum: relativeLuminanceRgb(...parseHex(fallbackCard)),
      effectiveWallLum: relativeLuminanceRgb(...parseHex(fallbackCard)),
    }
  }

  const sTr = Math.max(0, Math.min(100, Number(surfaceTr) || 0))
  const eTr = Math.max(0, Math.min(100, Number(elementTr) || 0))
  const aTr = Math.max(0, Math.min(100, Number(acrylicTr) || 0))
  const dim = Math.max(0, Math.min(75, Number(wallpaperDimPct) || 0)) / 100
  const imgLum = Number.isFinite(metrics?.meanLuminance) ? metrics.meanLuminance : (isDark ? 0.14 : 0.62)
  const imgStd = Number.isFinite(metrics?.stdLuminance) ? metrics.stdLuminance : 0.18

  const wallLum = imgLum * (1 - dim)
  const wallStd = imgStd * (1 - dim)
  const cardLum = relativeLuminanceRgb(...parseHex(fallbackCard))
  const cardAlpha = (100 - sTr) / 100
  const effCardLum = cardAlpha * cardLum + (1 - cardAlpha) * wallLum

  const LIGHT_INK = '#F8FAFC'
  const LIGHT_SECONDARY = '#E2E8F0'
  const DARK_INK = '#111318'
  const DARK_SECONDARY = '#2D3440'
  const LIGHT_INK_LUM = relativeLuminanceRgb(248, 250, 252)
  const DARK_INK_LUM = relativeLuminanceRgb(17, 19, 24)

  // Bare-ground text (directly over wallpaper: page titles, Classic header/tabs/wheels)
  const bareLightCr = contrastRatioLuminance(LIGHT_INK_LUM, wallLum)
  const bareDarkCr = contrastRatioLuminance(DARK_INK_LUM, wallLum)
  // Perceptually, white ink with a subtle dark shadow reads much cleaner than
  // black ink with a white halo across dark-to-mid wallpapers.
  const bareUseLight = wallLum <= 0.42 || bareLightCr >= bareDarkCr
  const bareTextColor = bareUseLight ? LIGHT_INK : DARK_INK
  const bareSecondaryColor = bareUseLight ? LIGHT_SECONDARY : DARK_SECONDARY
  const bareMidFactor = 1 - Math.min(1, Math.abs(wallLum - 0.28) / 0.34)
  const bareHaloStrength = Math.max(0.28, Math.min(0.88, 0.30 + wallStd * 1.45 + bareMidFactor * 0.38))
  const bareTextShadow = makeTextHalo(bareUseLight, bareHaloStrength)

  // Surface/card text (inside cards, tables, controls, nav)
  const nativeLum = relativeLuminanceRgb(...parseHex(fallbackText))
  const nativeIsLight = nativeLum > 0.35
  const nativeCr = contrastRatioLuminance(nativeLum, effCardLum)
  const cardLightCr = contrastRatioLuminance(LIGHT_INK_LUM, effCardLum)
  const cardDarkCr = contrastRatioLuminance(DARK_INK_LUM, effCardLum)

  let textColor = fallbackText
  let secondaryTextColor = fallbackSecondary
  let flipped = false

  if (sTr >= 30) {
    if (!nativeIsLight && effCardLum <= 0.24 && cardLightCr >= 4.0 && cardLightCr >= nativeCr * 1.15) {
      textColor = LIGHT_INK
      secondaryTextColor = LIGHT_SECONDARY
      flipped = true
    } else if (nativeIsLight && effCardLum >= 0.44 && cardDarkCr >= 7.0 && cardDarkCr >= nativeCr * 1.35) {
      textColor = DARK_INK
      secondaryTextColor = DARK_SECONDARY
      flipped = true
    }
  }

  // Even without polarity flip, strengthen muted secondary ink when transparent
  if (!flipped && Math.max(sTr, eTr, aTr) >= 16) {
    const boost = Math.min(0.62, ((Math.max(sTr, eTr * 0.85, aTr * 0.75) - 16) / 84) * 0.62)
    secondaryTextColor = mixHexRgb(fallbackSecondary, textColor, boost)
  }

  const resolvedTextLum = relativeLuminanceRgb(...parseHex(textColor))
  const resolvedIsLight = resolvedTextLum > 0.35
  const effectiveTr = Math.max(sTr, eTr * 0.75, aTr * 0.65)
  let textShadow = 'none'
  let chartStrokeColor = 'transparent'
  let chartStrokeWidth = '0'

  if (effectiveTr >= 14) {
    const trFactor = Math.max(0, Math.min(1, (effectiveTr - 12) / 88))
    const surfaceBusy = wallStd * (1 - cardAlpha * 0.85)
    const midPenalty = (1 - Math.min(1, Math.abs(effCardLum - 0.25) / 0.35)) * (1 - cardAlpha)
    const haloStrength = Math.max(0.16, Math.min(0.84, trFactor * (0.30 + surfaceBusy * 1.45 + midPenalty * 0.44)))
    textShadow = makeTextHalo(resolvedIsLight, haloStrength)
    chartStrokeColor = resolvedIsLight
      ? `rgba(0, 0, 0, ${(haloStrength * 0.78).toFixed(2)})`
      : `rgba(255, 255, 255, ${(haloStrength * 0.82).toFixed(2)})`
    chartStrokeWidth = effectiveTr >= 28 ? '2.5' : '1.5'
  }

  return {
    readableMode: effectiveTr >= 14 ? 'surface' : 'bare',
    textColor,
    secondaryTextColor,
    bareTextColor,
    bareSecondaryColor,
    textShadow,
    bareTextShadow,
    chartStrokeColor,
    chartStrokeWidth,
    primaryInk: flipped || sTr >= 30 ? readableInkOnLum(fallbackPrimary, effCardLum, textColor) : null,
    onContainerInk: flipped ? textColor : null,
    effectiveCardLum: effCardLum,
    effectiveWallLum: wallLum,
  }
}

export function computeTransparencyCssVars(
  surfaceTr = surfaceTransparency.value,
  elementTr = elementTransparency.value,
  isDark = false,
  acrylicTr = acrylicTransparency.value
) {
  const sTr = Math.max(0, Math.min(100, Number(surfaceTr) || 0))
  const eTr = Math.max(0, Math.min(100, Number(elementTr) || 0))
  const aTr = Math.max(0, Math.min(100, Number(acrylicTr) || 0))
  const cardAlpha = Math.max(0, Math.min(100, 100 - sTr))
  const controlAlpha = Math.max(0, Math.min(100, 100 - eTr))
  const containerAlpha = eTr < 0.5
    ? 100
    : Math.round(Math.max(12, 100 - eTr * 0.88))
  // Acrylic transparency:
  //   0%   = opaque top bar/flyouts + heaviest 28px frosted Acrylic blur on translucent cards
  //   50%  = balanced 50% translucent frosted Acrylic glass (14px blur) everywhere
  //   100% = crystal-clear transparent glass (0% top bar fill, 0px blur, zero haze)
  const navAlpha = Math.round(100 - aTr)
  const flyoutAlpha = Math.round(Math.max(12, 100 - aTr * 0.88))
  const frostBlurPx = Math.round(((100 - aTr) / 100) * 28)
  const satPct = Math.round(100 + ((100 - aTr) / 100) * 60)

  const cardOpaque = sTr < 0.5
  const controlOpaque = eTr < 0.5
  const navOpaque = aTr < 0.5
  const noFrost = frostBlurPx < 1

  const cardBlurPx = cardOpaque ? 0 : frostBlurPx
  const navBlurPx = navOpaque ? 0 : frostBlurPx
  const flyoutBlurPx = navOpaque ? 0 : frostBlurPx
  const controlBlurPx = controlOpaque ? 0 : Math.round(frostBlurPx * 0.65)
  const cardLuma = isDark ? 'brightness(95%)' : 'brightness(103%)'
  const navLuma = isDark ? 'brightness(93%)' : 'brightness(104%)'

  return {
    'surface-card-alpha': `${cardAlpha}%`,
    'surface-nav-alpha': `${navAlpha}%`,
    'surface-control-alpha': `${controlAlpha}%`,
    'surface-container-alpha': `${containerAlpha}%`,
    'surface-flyout-alpha': `${flyoutAlpha}%`,
    'surface-card-blur': (cardOpaque || noFrost) ? 'none' : `blur(${cardBlurPx}px) saturate(${satPct}%)`,
    'surface-nav-blur': (navOpaque || noFrost) ? 'none' : `blur(${navBlurPx}px) saturate(${satPct}%)`,
    'surface-flyout-blur': (navOpaque || noFrost) ? 'none' : `blur(${flyoutBlurPx}px) saturate(${satPct}%)`,
    'surface-control-blur': (controlOpaque || controlBlurPx < 1) ? 'none' : `blur(${controlBlurPx}px) saturate(${Math.min(140, satPct)}%)`,
    'fluent-card-alpha': `${cardAlpha}%`,
    'fluent-nav-alpha': `${navAlpha}%`,
    'fluent-flyout-alpha': `${flyoutAlpha}%`,
    'fluent-control-alpha': `${controlAlpha}%`,
    'fluent-card-blur': `${cardBlurPx}px`,
    'fluent-nav-blur': `${navBlurPx}px`,
    'fluent-flyout-blur': `${flyoutBlurPx}px`,
    'fluent-card-blur-filter': (cardOpaque || noFrost) ? 'none' : `blur(${cardBlurPx}px) saturate(${satPct}%) ${cardLuma}`,
    'fluent-nav-blur-filter': (navOpaque || noFrost) ? 'none' : `blur(${navBlurPx}px) saturate(${satPct}%) ${navLuma}`,
    'fluent-flyout-blur-filter': (navOpaque || noFrost) ? 'none' : `blur(${flyoutBlurPx}px) saturate(${satPct}%) ${navLuma}`,
    'fluent-acrylic-noise': (cardOpaque || noFrost) ? 'none' : ACRYLIC_NOISE_URI,
    'fluent-nav-acrylic-noise': (navOpaque || noFrost) ? 'none' : ACRYLIC_NOISE_URI,
  }
}

export function applyBackgroundVars(overrides = {}) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const isDark = overrides.isDark ?? root.classList.contains('dark-mode')
  const nextPolarity = isDark ? 'dark' : 'light'
  if (activePolarity.value !== nextPolarity) {
    activePolarity.value = nextPolarity
  }

  if (overrides.cardHex) {
    lastThemeBase.cardHex = overrides.cardHex
    savedOnContainerBeforeFlip = null
  }
  if (overrides.baseTextHex) lastThemeBase.baseTextHex = overrides.baseTextHex
  if (overrides.baseSecondaryHex) lastThemeBase.baseSecondaryHex = overrides.baseSecondaryHex
  if (overrides.primaryHex) lastThemeBase.primaryHex = overrides.primaryHex
  lastThemeBase.isDark = Boolean(isDark)

  const sTr = overrides.surfaceTransparency ?? surfaceTransparency.value
  const eTr = overrides.elementTransparency ?? elementTransparency.value
  const aTr = overrides.acrylicTransparency ?? acrylicTransparency.value
  const blur = overrides.wallpaperBlur ?? wallpaperBlur.value
  const dim = overrides.wallpaperDim ?? (isDark ? wallpaperDimDark.value : wallpaperDimLight.value)

  root.dataset.hasWallpaper = hasWallpaper.value ? 'true' : 'false'
  root.style.setProperty('--wallpaper-blur', `${clampInt(blur, 0, 30, 6)}px`)
  root.style.setProperty('--wallpaper-dim', `${clampInt(dim, 0, 75, isDark ? 28 : 10) / 100}`)

  const tokens = computeTransparencyCssVars(sTr, eTr, isDark, aTr)
  for (const [key, value] of Object.entries(tokens)) {
    root.style.setProperty(`--${key}`, value)
  }

  const readability = computeAdaptiveTextTokens({
    hasWallpaper: hasWallpaper.value,
    isDark: Boolean(isDark),
    surfaceTr: sTr,
    elementTr: eTr,
    acrylicTr: aTr,
    wallpaperDimPct: dim,
    metrics: activeSlot.value?.extractedPalette?.metrics || null,
    cardHex: lastThemeBase.cardHex,
    baseTextHex: lastThemeBase.baseTextHex,
    baseSecondaryHex: lastThemeBase.baseSecondaryHex,
    primaryHex: lastThemeBase.primaryHex,
  })

  root.dataset.wallpaperReadable = readability.readableMode
  root.style.setProperty('--text-color', readability.textColor)
  root.style.setProperty('--text-color-secondary', readability.secondaryTextColor)
  root.style.setProperty('--surface-500', readability.secondaryTextColor)
  root.style.setProperty('--settings-input-text', readability.textColor)
  if (readability.primaryInk) {
    root.style.setProperty('--primary-ink', readability.primaryInk)
  }
  if (readability.onContainerInk) {
    if (savedOnContainerBeforeFlip === null) {
      savedOnContainerBeforeFlip = root.style.getPropertyValue('--on-primary-container')
    }
    root.style.setProperty('--on-primary-container', readability.onContainerInk)
  } else if (savedOnContainerBeforeFlip !== null) {
    if (savedOnContainerBeforeFlip) {
      root.style.setProperty('--on-primary-container', savedOnContainerBeforeFlip)
    } else {
      root.style.removeProperty('--on-primary-container')
    }
    savedOnContainerBeforeFlip = null
  }
  root.style.setProperty('--wallpaper-text-shadow', readability.textShadow)
  root.style.setProperty('--wallpaper-bare-text-color', readability.bareTextColor)
  root.style.setProperty('--wallpaper-bare-secondary-color', readability.bareSecondaryColor)
  root.style.setProperty('--wallpaper-bare-text-shadow', readability.bareTextShadow)
  root.style.setProperty('--chart-text-stroke-color', readability.chartStrokeColor)
  root.style.setProperty('--chart-text-stroke-width', readability.chartStrokeWidth)
}

hydrateMeta()

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === BACKGROUND_META_KEY && event.newValue) {
      suppressSave = true
      hydrateMeta()
      loadWallpaperBlob(true)
      applyBackgroundVars()
      suppressSave = false
    }
  })
}

watch(
  [
    separateWallpapers,
    wallpaperBlur,
    wallpaperDimLight,
    wallpaperDimDark,
    surfaceTransparency,
    elementTransparency,
    acrylicTransparency,
    md3UseWallpaperColor,
    desktopWindowSync,
    () => slots.shared.hasWallpaper,
    () => slots.shared.selectedSeedIndex,
    () => slots.shared.liveDesktopSync,
    () => slots.light.hasWallpaper,
    () => slots.light.selectedSeedIndex,
    () => slots.light.liveDesktopSync,
    () => slots.dark.hasWallpaper,
    () => slots.dark.selectedSeedIndex,
    () => slots.dark.liveDesktopSync,
  ],
  () => {
    applyBackgroundVars()
    saveMeta()
    backgroundRevision.value += 1
  }
)

function schedulePreview(patch) {
  pendingPreview = { ...(pendingPreview || {}), ...patch }
  if (previewRaf || typeof window === 'undefined') return
  previewRaf = window.requestAnimationFrame(() => {
    previewRaf = 0
    if (pendingPreview) {
      applyBackgroundVars(pendingPreview)
      pendingPreview = null
    }
  })
}

function cancelPreview() {
  if (previewRaf && typeof window !== 'undefined') {
    window.cancelAnimationFrame(previewRaf)
    previewRaf = 0
  }
  pendingPreview = null
}

async function copySlotData(fromKey, toKey) {
  if (fromKey === toKey) return
  const src = slots[fromKey]
  const dst = slots[toKey]
  if (!src.hasWallpaper) return
  try {
    const blob = await idbGet(SLOT_IDB_KEYS[fromKey])
    if (blob instanceof Blob) {
      await idbSet(SLOT_IDB_KEYS[toKey], blob)
      setSlotUrlFromBlob(toKey, blob)
      dst.hasWallpaper = true
      dst.wallpaperName = src.wallpaperName
      dst.sourceKind = src.sourceKind
      dst.liveDesktopSync = Boolean(src.liveDesktopSync)
      dst.extractedPalette = src.extractedPalette
      dst.selectedSeedIndex = src.selectedSeedIndex
    }
  } catch (e) {
    console.warn(`Failed to copy wallpaper slot ${fromKey} -> ${toKey}:`, e)
  }
}

export function useBackground() {
  const uploadWallpaper = async (file, targetSlot = null, sourceKind = 'custom') => {
    uploadError.value = ''
    if (!file || !(file instanceof Blob)) return false
    if (file.type && !file.type.startsWith('image/')) {
      uploadError.value = 'invalidType'
      return false
    }
    if (file.size > MAX_IMAGE_BYTES) {
      uploadError.value = 'tooLarge'
      return false
    }

    const slotKey = normalizeSlotKey(targetSlot || activeSlotKey.value)
    uploading.value = true
    try {
      const palette = await extractWallpaperPalette(file)
      await idbSet(SLOT_IDB_KEYS[slotKey], file)
      setSlotUrlFromBlob(slotKey, file)

      const slot = slots[slotKey]
      const isDesktopSource = sourceKind === 'desktop' || sourceKind === 'workerw-live'
      slot.wallpaperName = file.name || 'wallpaper'
      slot.sourceKind = sourceKind
      slot.liveDesktopSync = isDesktopSource
      slot.extractedPalette = palette
      slot.selectedSeedIndex = 0
      slot.hasWallpaper = true
      slotLastIdbSaveAt[slotKey] = Date.now()
      slotLastPaletteCheckAt[slotKey] = Date.now()
      if (!isDesktopSource) slotEtags[slotKey] = ''
      hydratedBlobs = true

      if (surfaceTransparency.value === 0) {
        surfaceTransparency.value = 22
      }
      if (elementTransparency.value === 0) {
        elementTransparency.value = 14
      }
      if (acrylicTransparency.value === 0) {
        acrylicTransparency.value = 42
      }
      applyBackgroundVars()
      saveMeta()
      return true
    } catch (e) {
      console.warn('Wallpaper upload failed:', e)
      uploadError.value = 'failed'
      return false
    } finally {
      uploading.value = false
    }
  }

  const clearWallpaper = async (targetSlot = null) => {
    uploadError.value = ''
    const slotKey = normalizeSlotKey(targetSlot || activeSlotKey.value)
    try {
      await idbDelete(SLOT_IDB_KEYS[slotKey])
    } catch { /* ignore */ }
    revokeSlotUrl(slotKey)
    slotEtags[slotKey] = ''
    Object.assign(slots[slotKey], createEmptySlot())
    applyBackgroundVars()
    saveMeta()
  }

  const setSeparateWallpapers = async (enabled) => {
    const next = Boolean(enabled)
    if (next === separateWallpapers.value) return
    if (next) {
      // Preserve active wallpaper in the current polarity slot when splitting
      const curPol = activePolarity.value
      if (slots.shared.hasWallpaper && !slots[curPol].hasWallpaper) {
        await copySlotData('shared', curPol)
      }
    } else {
      // Preserve currently visible polarity wallpaper when merging back
      const curPol = activePolarity.value
      if (!slots.shared.hasWallpaper && slots[curPol].hasWallpaper) {
        await copySlotData(curPol, 'shared')
      }
    }
    separateWallpapers.value = next
    applyBackgroundVars()
    saveMeta()
  }

  const setSelectedSeedIndex = (index, targetSlot = null) => {
    const slotKey = normalizeSlotKey(targetSlot || activeSlotKey.value)
    const slot = slots[slotKey]
    const count = slot.extractedPalette?.candidates?.length || 1
    slot.selectedSeedIndex = clampInt(index, 0, Math.max(0, count - 1), 0)
    saveMeta()
  }

  const getSlotState = (slotKey) => {
    const key = normalizeSlotKey(slotKey)
    const slot = slots[key]
    return {
      key,
      hasWallpaper: Boolean(slot.hasWallpaper),
      wallpaperName: slot.wallpaperName,
      sourceKind: slot.sourceKind || 'custom',
      liveDesktopSync: Boolean(slot.liveDesktopSync),
      url: slotUrls[key] || '',
      extractedPalette: slot.extractedPalette,
      candidates: slot.extractedPalette?.candidates || [],
      selectedSeedIndex: slot.selectedSeedIndex || 0,
    }
  }

  const setLiveDesktopSync = (enabled, targetSlot = null) => {
    const slotKey = normalizeSlotKey(targetSlot || activeSlotKey.value)
    const slot = slots[slotKey]
    slot.liveDesktopSync = Boolean(enabled)
    saveMeta()
  }

  const previewSurfaceTransparency = (v) => schedulePreview({ surfaceTransparency: Number(v) })
  const setSurfaceTransparency = (v) => {
    cancelPreview()
    const clamped = clampInt(v, 0, 100, 0)
    surfaceTransparency.value = clamped
    applyBackgroundVars({ surfaceTransparency: clamped })
  }

  const previewElementTransparency = (v) => schedulePreview({ elementTransparency: Number(v) })
  const setElementTransparency = (v) => {
    cancelPreview()
    const clamped = clampInt(v, 0, 100, 0)
    elementTransparency.value = clamped
    applyBackgroundVars({ elementTransparency: clamped })
  }

  const previewAcrylicTransparency = (v) => schedulePreview({ acrylicTransparency: Number(v) })
  const setAcrylicTransparency = (v) => {
    cancelPreview()
    const clamped = clampInt(v, 0, 100, 0)
    acrylicTransparency.value = clamped
    applyBackgroundVars({ acrylicTransparency: clamped })
  }

  const requestApplyWallpaperColor = (targetSlot = null) => {
    const slotKey = normalizeSlotKey(targetSlot || activeSlotKey.value)
    wallpaperColorApplyRequest.value = {
      seq: wallpaperColorApplyRequest.value.seq + 1,
      slotKey,
    }
  }

  const previewWallpaperBlur = (v) => schedulePreview({ wallpaperBlur: Number(v) })
  const setWallpaperBlur = (v) => {
    cancelPreview()
    const clamped = clampInt(v, 0, 30, 6)
    wallpaperBlur.value = clamped
    applyBackgroundVars({ wallpaperBlur: clamped })
  }

  const previewWallpaperDim = (v, polarity = null) => {
    const targetPol = polarity === 'light' || polarity === 'dark' ? polarity : activePolarity.value
    if (targetPol === activePolarity.value) {
      schedulePreview({ wallpaperDim: Number(v) })
    }
  }
  const setWallpaperDim = (v, polarity = null) => {
    cancelPreview()
    const targetPol = polarity === 'light' || polarity === 'dark' ? polarity : activePolarity.value
    const fallback = targetPol === 'dark' ? 28 : 10
    const clamped = clampInt(v, 0, 75, fallback)
    if (targetPol === 'dark') {
      wallpaperDimDark.value = clamped
    } else {
      wallpaperDimLight.value = clamped
    }
    if (targetPol === activePolarity.value) {
      applyBackgroundVars({ wallpaperDim: clamped })
    } else {
      saveMeta()
    }
  }

  const setInferredWindowLayout = (info) => {
    inferredWindowLayout.value = info
  }

  const setLiveSyncState = (patch) => {
    if (!patch || typeof patch !== 'object') return
    if (patch.status !== undefined) liveSyncState.status = patch.status
    if (patch.fps !== undefined) liveSyncState.fps = Math.max(0, Math.round(Number(patch.fps) || 0))
  }

  // Called gently by the 60fps WebSocket stream to update slot metadata, periodically
  // snapshot the latest frame into IndexedDB, and refresh AOSP palette on scene changes.
  const applyLiveStreamFrameMeta = (blob, sourceHeader, targetSlot = null, forcePersist = false) => {
    const slotKey = normalizeSlotKey(targetSlot || activeSlotKey.value)
    const slot = slots[slotKey]
    if (!slot.hasWallpaper || !slot.liveDesktopSync) return

    const nextSourceKind = sourceHeader === 'workerw-live' ? 'workerw-live' : 'desktop'
    const sourceSwitched = slot.sourceKind !== nextSourceKind
    if (sourceSwitched) {
      slot.sourceKind = nextSourceKind
      slot.wallpaperName = nextSourceKind === 'workerw-live'
        ? 'Live Desktop Wallpaper Snapshot'
        : 'Windows Desktop Wallpaper'
      saveMeta()
    }

    if (!(blob instanceof Blob) || blob.size === 0) return

    const nowMs = Date.now()
    if (forcePersist || sourceSwitched || nowMs - slotLastIdbSaveAt[slotKey] >= 12000) {
      slotLastIdbSaveAt[slotKey] = nowMs
      idbSet(SLOT_IDB_KEYS[slotKey], blob).catch(() => {})
      // Keep base <img> fallback synced with the periodic snapshot so View Transition ripples
      // and idle/pause states always match the latest frame.
      const nextFallbackUrl = URL.createObjectURL(blob)
      const prevUrl = objectUrls[slotKey]
      objectUrls[slotKey] = nextFallbackUrl
      slotUrls[slotKey] = nextFallbackUrl
      if (prevUrl) URL.revokeObjectURL(prevUrl)
    }

    if (sourceSwitched || nowMs - slotLastPaletteCheckAt[slotKey] >= 10000) {
      slotLastPaletteCheckAt[slotKey] = nowMs
      extractWallpaperPalette(blob).then((palette) => {
        if (!slot.hasWallpaper || !slot.liveDesktopSync) return
        const prevSeed = slot.extractedPalette?.seed
        if (palette && palette.seed && palette.seed !== prevSeed) {
          slot.extractedPalette = palette
          const maxIdx = Math.max(0, (palette.candidates?.length || 1) - 1)
          slot.selectedSeedIndex = Math.min(slot.selectedSeedIndex, maxIdx)
          saveMeta()
        }
      }).catch(() => {})
    }
  }

  const setMd3UseWallpaperColor = (enabled) => {
    md3UseWallpaperColor.value = Boolean(enabled)
  }

  const setDesktopWindowSync = (enabled) => {
    desktopWindowSync.value = Boolean(enabled)
  }

  const useDesktopWallpaper = async (apiBase = '', targetSlot = null) => {
    uploadError.value = ''
    uploading.value = true
    try {
      const resp = await fetch(`${apiBase}/api/wallpaper/desktop?t=${Date.now()}`, { cache: 'no-store' })
      if (!resp.ok) {
        uploadError.value = 'desktopUnavailable'
        return false
      }
      const sourceHeader = resp.headers.get('X-Wallpaper-Source') || 'static-file'
      const etag = resp.headers.get('ETag') || ''
      const blob = await resp.blob()
      if (!blob || blob.size === 0) {
        uploadError.value = 'desktopUnavailable'
        return false
      }
      const slotKey = normalizeSlotKey(targetSlot || activeSlotKey.value)
      slotEtags[slotKey] = etag
      const label = sourceHeader === 'workerw-live'
        ? 'Live Desktop Wallpaper Snapshot'
        : 'Windows Desktop Wallpaper'
      const file = new File([blob], label, { type: blob.type || 'image/jpeg' })
      uploading.value = false
      return await uploadWallpaper(file, slotKey, sourceHeader === 'workerw-live' ? 'workerw-live' : 'desktop')
    } catch (e) {
      console.warn('Desktop wallpaper load failed:', e)
      uploadError.value = 'desktopUnavailable'
      return false
    } finally {
      uploading.value = false
    }
  }

  // Tear-free, double-buffered live frame refresh for desktop-captured wallpapers.
  // Pre-decodes the incoming image before swapping the active ObjectURL and uses
  // ETag / 304 Not Modified so static wallpapers cost ~0 CPU/bandwidth.
  const syncLiveDesktopWallpaperFrame = async (apiBase = '', targetSlot = null) => {
    const slotKey = normalizeSlotKey(targetSlot || activeSlotKey.value)
    const slot = slots[slotKey]
    if (liveSyncInFlight || !slot.hasWallpaper || !slot.liveDesktopSync) {
      return { ok: false, skipped: true, source: slot.sourceKind }
    }
    liveSyncInFlight = true
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    try {
      const headers = {}
      if (slotEtags[slotKey]) headers['If-None-Match'] = slotEtags[slotKey]
      const resp = await fetch(
        `${apiBase}/api/wallpaper/desktop?maxEdge=1280&quality=78&t=${Date.now()}`,
        { cache: 'no-store', headers }
      )
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
      const sourceHeader = resp.headers.get('X-Wallpaper-Source')
      const nextSourceKind = sourceHeader === 'workerw-live' ? 'workerw-live' : 'desktop'
      if (resp.status === 304) {
        if (sourceHeader && slot.sourceKind !== nextSourceKind) slot.sourceKind = nextSourceKind
        return { ok: true, changed: false, source: slot.sourceKind, elapsed }
      }
      if (!resp.ok) {
        return { ok: false, changed: false, source: slot.sourceKind, elapsed }
      }
      const etag = resp.headers.get('ETag') || ''
      const blob = await resp.blob()
      if (!blob || blob.size === 0 || !slot.liveDesktopSync || !slot.hasWallpaper) {
        return { ok: false, changed: false, source: slot.sourceKind, elapsed }
      }

      const nextUrl = URL.createObjectURL(blob)
      try {
        if (typeof Image !== 'undefined') {
          const probe = new Image()
          probe.src = nextUrl
          if (typeof probe.decode === 'function') {
            await probe.decode().catch(() => {})
          }
        }
      } catch { /* fallback swap */ }

      // Guard in case user cleared or disabled sync while decoding
      if (!slot.hasWallpaper || !slot.liveDesktopSync) {
        URL.revokeObjectURL(nextUrl)
        return { ok: false, changed: false, source: slot.sourceKind, elapsed }
      }

      const prevUrl = objectUrls[slotKey]
      objectUrls[slotKey] = nextUrl
      slotUrls[slotKey] = nextUrl
      if (prevUrl) URL.revokeObjectURL(prevUrl)
      if (etag) slotEtags[slotKey] = etag

      const sourceSwitched = slot.sourceKind !== nextSourceKind
      slot.sourceKind = nextSourceKind
      if (sourceSwitched) {
        slot.wallpaperName = nextSourceKind === 'workerw-live'
          ? 'Live Desktop Wallpaper Snapshot'
          : 'Windows Desktop Wallpaper'
      }

      const nowMs = Date.now()
      // Throttle IndexedDB writes so live frames never hammer disk I/O
      if (sourceSwitched || nowMs - slotLastIdbSaveAt[slotKey] >= 10000) {
        slotLastIdbSaveAt[slotKey] = nowMs
        idbSet(SLOT_IDB_KEYS[slotKey], blob).catch(() => {})
      }

      // Gently refresh AOSP palette on slideshow/scene switches (throttled to avoid UI color flicker)
      if (sourceSwitched || nowMs - slotLastPaletteCheckAt[slotKey] >= 8000) {
        slotLastPaletteCheckAt[slotKey] = nowMs
        extractWallpaperPalette(blob).then((palette) => {
          if (!slot.hasWallpaper || !slot.liveDesktopSync) return
          const prevSeed = slot.extractedPalette?.seed
          if (palette && palette.seed && palette.seed !== prevSeed) {
            slot.extractedPalette = palette
            const maxIdx = Math.max(0, (palette.candidates?.length || 1) - 1)
            slot.selectedSeedIndex = Math.min(slot.selectedSeedIndex, maxIdx)
            saveMeta()
          }
        }).catch(() => {})
      }

      return { ok: true, changed: true, source: slot.sourceKind, elapsed }
    } catch {
      return { ok: false, changed: false, source: slot.sourceKind, elapsed: 500 }
    } finally {
      liveSyncInFlight = false
    }
  }

  const wallpaperPaletteReady = computed(() => Boolean(hasWallpaper.value && activeExtractedCandidate.value))

  return {
    separateWallpapers,
    activePolarity,
    activeSlotKey,
    slots,
    slotUrls,
    hasWallpaper,
    wallpaperName,
    wallpaperSourceKind,
    liveDesktopSync,
    wallpaperUrl,
    wallpaperBlur,
    wallpaperDim,
    wallpaperDimLight,
    wallpaperDimDark,
    surfaceTransparency,
    elementTransparency,
    acrylicTransparency,
    extractedPalette,
    extractedCandidates,
    selectedSeedIndex,
    activeExtractedCandidate,
    md3UseWallpaperColor,
    desktopWindowSync,
    inferredWindowLayout,
    liveSyncState,
    wallpaperColorApplyRequest,
    backgroundRevision,
    wallpaperPaletteReady,
    uploading,
    uploadError,
    getSlotState,
    loadWallpaperBlob,
    applyBackgroundVars,
    uploadWallpaper,
    useDesktopWallpaper,
    clearWallpaper,
    setSeparateWallpapers,
    setSelectedSeedIndex,
    requestApplyWallpaperColor,
    previewSurfaceTransparency,
    setSurfaceTransparency,
    previewElementTransparency,
    setElementTransparency,
    previewAcrylicTransparency,
    setAcrylicTransparency,
    previewWallpaperBlur,
    setWallpaperBlur,
    previewWallpaperDim,
    setWallpaperDim,
    setMd3UseWallpaperColor,
    setDesktopWindowSync,
    setLiveDesktopSync,
    setLiveSyncState,
    applyLiveStreamFrameMeta,
    syncLiveDesktopWallpaperFrame,
    setInferredWindowLayout,
  }
}
