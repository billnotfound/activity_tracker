// AOSP Monet / Material Design 3 Dynamic Color Engine (pure JS, zero external deps).
// Implements:
// 1. Perceptual OKLCH + exact CIE L* (0..100) tonal palette math matching Material 3
//    HCT tone definitions (T6, T10, T12, T17, T20, T22, T30, T40, T50, T60, T70, T80,
//    T90, T92, T94, T96, T98, T100) with smooth in-gamut sRGB chroma clamping.
// 2. AOSP Score.score() multi-seed extraction producing up to 4 distinct selectable
//    wallpaper color options (falling back to AOSP Monet variants — TonalSpot, Vibrant,
//    Expressive, Neutral — when a wallpaper has fewer than 4 distinct hues).
// 3. Full Material Design 3 Light & Dark color role maps (Primary, Secondary, Tertiary,
//    Containers, Surface Containers Lowest/Low/Default/High/Highest, Outline & Variant).

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function toHex(r, g, b) {
  return '#' + [r, g, b]
    .map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}

export function parseHex(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim())
  if (!m) return [103, 80, 164]
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

// ---------- sRGB <-> Linear sRGB <-> CIE Y / L* <-> OKLCH ----------

function srgbChannelToLinear(c8) {
  const c = clamp(c8, 0, 255) / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function linearChannelToSrgb8(lin) {
  const c = clamp(lin, 0, 1)
  const s = c <= 0.0031308 ? 12.92 * c : 1.055 * (c ** (1 / 2.4)) - 0.055
  return clamp(Math.round(s * 255), 0, 255)
}

export function relativeLuminanceRgb(r, g, b) {
  return relativeLuminanceLinear(
    srgbChannelToLinear(r),
    srgbChannelToLinear(g),
    srgbChannelToLinear(b),
  )
}

export function contrastRatioLuminance(lumA, lumB) {
  const hi = Math.max(lumA, lumB)
  const lo = Math.min(lumA, lumB)
  return (hi + 0.05) / (lo + 0.05)
}

export function contrastRatioHex(hexA, hexB) {
  const [r1, g1, b1] = parseHex(hexA)
  const [r2, g2, b2] = parseHex(hexB)
  return contrastRatioLuminance(relativeLuminanceRgb(r1, g1, b1), relativeLuminanceRgb(r2, g2, b2))
}

function relativeLuminanceLinear(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function lstarFromY(y) {
  const yn = clamp(y, 0, 1)
  const e = 216 / 24389
  const k = 24389 / 27
  return yn <= e ? yn * k : 116 * Math.cbrt(yn) - 16
}

export function yFromLstar(tone) {
  const t = clamp(tone, 0, 100)
  if (t <= 8) return t / (24389 / 27)
  const ft = (t + 16) / 116
  return ft * ft * ft
}

function linearSrgbToOklch(r, g, b) {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b

  const l_ = Math.cbrt(Math.max(0, l))
  const m_ = Math.cbrt(Math.max(0, m))
  const s_ = Math.cbrt(Math.max(0, s))

  const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
  const a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
  const bk = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_

  const C = Math.hypot(a, bk)
  let H = Math.atan2(bk, a) * (180 / Math.PI)
  if (H < 0) H += 360
  return [L, C, H]
}

function oklchToLinearSrgb(L, C, hueDeg) {
  const rad = (((hueDeg % 360) + 360) % 360) * (Math.PI / 180)
  const a = C * Math.cos(rad)
  const b = C * Math.sin(rad)

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b

  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  return [r, g, bl]
}

function isInSrgbGamut(rgb) {
  const eps = 1e-4
  return rgb[0] >= -eps && rgb[0] <= 1 + eps
    && rgb[1] >= -eps && rgb[1] <= 1 + eps
    && rgb[2] >= -eps && rgb[2] <= 1 + eps
}

// Convert HCT-like chroma (0..120) to OKLCH chroma (~0..0.34).
const HCT_TO_OK_CHROMA = 0.00285

export function rgbToPerceptual(r, g, b) {
  const rl = srgbChannelToLinear(r)
  const gl = srgbChannelToLinear(g)
  const bl = srgbChannelToLinear(b)
  const [L, C, H] = linearSrgbToOklch(rl, gl, bl)
  const tone = lstarFromY(relativeLuminanceLinear(rl, gl, bl))
  return { h: H, c: C / HCT_TO_OK_CHROMA, tone, okL: L, okC: C }
}

/**
 * Compute an exact Material Design 3 tone color for (hueDeg, hctChroma, tone 0..100).
 * Solves for exact CIE L* luminance (matching HCT Tone) while preserving perceptual
 * OKLCH hue and clamping chroma smoothly to the sRGB gamut boundary.
 */
export function tonalHex(hueDeg, hctChroma, tone) {
  const t = clamp(tone, 0, 100)
  if (t <= 0.2) return '#000000'
  if (t >= 99.8) return '#FFFFFF'

  const hue = ((hueDeg % 360) + 360) % 360
  const targetY = yFromLstar(t)
  const maxOkC = Math.max(0, hctChroma * HCT_TO_OK_CHROMA)

  // Solve for OKLCH L that yields exact targetY at a given chroma.
  const solveForChroma = (okC) => {
    let lo = 0
    let hi = 1
    let rgb = [0, 0, 0]
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) * 0.5
      rgb = oklchToLinearSrgb(mid, okC, hue)
      const y = relativeLuminanceLinear(rgb[0], rgb[1], rgb[2])
      if (y < targetY) lo = mid
      else hi = mid
    }
    return rgb
  }

  let candidate = solveForChroma(maxOkC)
  if (!isInSrgbGamut(candidate) && maxOkC > 1e-4) {
    let loC = 0
    let hiC = maxOkC
    let best = solveForChroma(0)
    for (let i = 0; i < 14; i++) {
      const midC = (loC + hiC) * 0.5
      const rgb = solveForChroma(midC)
      if (isInSrgbGamut(rgb)) {
        best = rgb
        loC = midC
      } else {
        hiC = midC
      }
    }
    candidate = best
  }

  return toHex(
    linearChannelToSrgb8(candidate[0]),
    linearChannelToSrgb8(candidate[1]),
    linearChannelToSrgb8(candidate[2]),
  )
}

function hueDistance(a, b) {
  const d = Math.abs(a - b) % 360
  return Math.min(d, 360 - d)
}

function rotateHue(hue, delta) {
  return (((hue + delta) % 360) + 360) % 360
}

// ---------- AOSP Monet Scheme Variants (Android 12–15 ThemeOverlayController) ----------

const MONET_VARIANTS = {
  // Default Android Material You scheme (SchemeTonalSpot)
  tonalSpot: (h, c) => ({
    a1: { h, c: clamp(Math.max(c, 36), 36, 48) },
    a2: { h, c: 16 },
    a3: { h: rotateHue(h, 60), c: 24 },
    n1: { h, c: 4 },
    n2: { h, c: 8 },
  }),
  // Higher chroma, analogous secondary/tertiary (SchemeVibrant)
  vibrant: (h, c) => ({
    a1: { h, c: clamp(Math.max(c, 52), 48, 66) },
    a2: { h: rotateHue(h, 18), c: 24 },
    a3: { h: rotateHue(h, 38), c: 32 },
    n1: { h, c: 9 },
    n2: { h, c: 12 },
  }),
  // Bold complementary/triadic Android 14+ Expressive scheme (SchemeExpressive)
  expressive: (h) => ({
    a1: { h: rotateHue(h, 240), c: 42 },
    a2: { h: rotateHue(h, 45), c: 24 },
    a3: { h: rotateHue(h, 120), c: 32 },
    n1: { h: rotateHue(h, 15), c: 7 },
    n2: { h: rotateHue(h, 15), c: 11 },
  }),
  // Calm low-chroma editorial scheme (SchemeNeutral / Fidelity-calm)
  neutral: (h) => ({
    a1: { h, c: 14 },
    a2: { h, c: 8 },
    a3: { h: rotateHue(h, 40), c: 16 },
    n1: { h, c: 2 },
    n2: { h, c: 4 },
  }),
}

function buildRoleMap(palettes, isDark) {
  const { a1, a2, a3, n1, n2 } = palettes
  const t = (p, tone) => tonalHex(p.h, p.c, tone)

  if (isDark) {
    return {
      'primary-color': t(a1, 80),
      'on-primary': t(a1, 20),
      'primary-container': t(a1, 30),
      'on-primary-container': t(a1, 90),
      'secondary-color': t(a2, 80),
      'on-secondary': t(a2, 20),
      'secondary-container': t(a2, 30),
      'on-secondary-container': t(a2, 90),
      'accent-color': t(a3, 80),
      'on-accent': t(a3, 20),
      'tertiary-container': t(a3, 30),
      'on-tertiary-container': t(a3, 90),
      // Official Material Design 3 Dark Surface Container Roles
      'surface-ground': t(n1, 6),            // surface
      'surface-card': t(n1, 10),             // surfaceContainerLow
      'surface-100': t(n1, 12),              // surfaceContainer
      'surface-200': t(n1, 17),              // surfaceContainerHigh
      'surface-elevated': t(n1, 19),         // elevated flyout/dialog
      'surface-300': t(n1, 22),              // surfaceContainerHighest
      'surface-400': t(n2, 60),              // outline
      'surface-500': t(n2, 80),              // onSurfaceVariant
      'text-color': t(n1, 90),               // onSurface
      'text-color-secondary': t(n2, 80),     // onSurfaceVariant
      'border-color': t(n2, 30),             // outlineVariant
      'outline-color': t(n2, 60),            // outline
      'settings-input-bg': t(n1, 12),
      'settings-input-text': t(n1, 90),
      'settings-input-placeholder': t(n2, 62),
    }
  }

  return {
    'primary-color': t(a1, 40),
    'on-primary': t(a1, 100),
    'primary-container': t(a1, 90),
    'on-primary-container': t(a1, 10),
    'secondary-color': t(a2, 40),
    'on-secondary': t(a2, 100),
    'secondary-container': t(a2, 90),
    'on-secondary-container': t(a2, 10),
    'accent-color': t(a3, 40),
    'on-accent': t(a3, 100),
    'tertiary-container': t(a3, 90),
    'on-tertiary-container': t(a3, 10),
    // Official Material Design 3 Light Surface Container Roles
    'surface-ground': t(n1, 98),             // surface
    'surface-elevated': t(n1, 100),          // surfaceContainerLowest
    'surface-card': t(n1, 96),               // surfaceContainerLow
    'surface-100': t(n1, 94),                // surfaceContainer
    'surface-200': t(n1, 92),                // surfaceContainerHigh
    'surface-300': t(n1, 90),                // surfaceContainerHighest
    'surface-400': t(n2, 50),                // outline
    'surface-500': t(n2, 30),                // onSurfaceVariant
    'text-color': t(n1, 10),                 // onSurface
    'text-color-secondary': t(n2, 30),       // onSurfaceVariant
    'border-color': t(n2, 80),               // outlineVariant
    'outline-color': t(n2, 50),              // outline
    'settings-input-bg': t(n1, 100),
    'settings-input-text': t(n1, 10),
    'settings-input-placeholder': t(n2, 45),
  }
}

/**
 * Build a complete AOSP / Material Design 3 dynamic scheme candidate from a seed color.
 */
export function buildMaterial3SchemeFromSeed(seedHex, variant = 'tonalSpot', id = 'seed-0') {
  const [r, g, b] = parseHex(seedHex)
  const { h, c } = rgbToPerceptual(r, g, b)
  const safeH = c < 4 ? 265 : h
  const safeC = c < 4 ? 28 : c
  const factory = MONET_VARIANTS[variant] || MONET_VARIANTS.tonalSpot
  const palettes = factory(safeH, safeC)

  const light = buildRoleMap(palettes, false)
  const dark = buildRoleMap(palettes, true)

  // AOSP ThemePicker circular orb uses vivid distinguishable tones:
  // Top semicircle = Primary (a1), Bottom-left = Secondary (a2), Bottom-right = Tertiary (a3)
  const orbLight = [
    tonalHex(palettes.a1.h, palettes.a1.c, 60),
    tonalHex(palettes.a2.h, palettes.a2.c, 80),
    tonalHex(palettes.a3.h, palettes.a3.c, 74),
  ]
  const orbDark = [
    tonalHex(palettes.a1.h, palettes.a1.c, 78),
    tonalHex(palettes.a2.h, palettes.a2.c, 58),
    tonalHex(palettes.a3.h, palettes.a3.c, 68),
  ]

  return {
    id,
    seed: toHex(r, g, b),
    variant,
    light,
    dark,
    orbLight,
    orbDark,
    swatches: [light['primary-color'], light['secondary-color'], light['accent-color']],
    darkSwatches: [dark['primary-color'], dark['secondary-color'], dark['accent-color']],
  }
}

/**
 * Compute official Material Design 3 tonal surfaces & containers for any preset
 * (primary, secondary, accent) so manual MD3 presets also obey AOSP / M3 surface roles.
 */
export function buildMaterial3SurfacesFromColors(primaryHex, secondaryHex, tertiaryHex, isDark) {
  const [pr, pg, pb] = parseHex(primaryHex)
  const [sr, sg, sb] = parseHex(secondaryHex || primaryHex)
  const [tr, tg, tb] = parseHex(tertiaryHex || primaryHex)

  const p = rgbToPerceptual(pr, pg, pb)
  const s = rgbToPerceptual(sr, sg, sb)
  const a = rgbToPerceptual(tr, tg, tb)

  const palettes = {
    a1: { h: p.c < 4 ? 265 : p.h, c: clamp(Math.max(p.c, 28), 24, 56) },
    a2: { h: s.c < 4 ? p.h : s.h, c: clamp(Math.max(s.c, 14), 12, 36) },
    a3: { h: a.c < 4 ? rotateHue(p.h, 60) : a.h, c: clamp(Math.max(a.c, 18), 16, 42) },
    n1: { h: p.c < 4 ? 265 : p.h, c: p.c < 4 ? 2 : 4 },
    n2: { h: p.c < 4 ? 265 : p.h, c: p.c < 4 ? 4 : 8 },
  }

  return buildRoleMap(palettes, Boolean(isDark))
}

/**
 * Derive a single-candidate bundle (also used as fallback / compatibility helper).
 */
export function deriveMaterialPalette(primaryHex, metrics = null) {
  const candidates = [
    buildMaterial3SchemeFromSeed(primaryHex, 'tonalSpot', 'seed-0'),
    buildMaterial3SchemeFromSeed(primaryHex, 'vibrant', 'seed-1'),
    buildMaterial3SchemeFromSeed(primaryHex, 'expressive', 'seed-2'),
    buildMaterial3SchemeFromSeed(primaryHex, 'neutral', 'seed-3'),
  ]
  return packagePaletteBundle(candidates, metrics)
}

function normalizeImageMetrics(metrics, fallbackHex = '#6750A4') {
  if (metrics && Number.isFinite(metrics.meanLuminance) && Number.isFinite(metrics.stdLuminance)) {
    const avgRgb = Array.isArray(metrics.avgRgb) && metrics.avgRgb.length === 3
      ? metrics.avgRgb.map(v => clamp(Math.round(Number(v) || 0), 0, 255))
      : parseHex(fallbackHex)
    return {
      meanLuminance: clamp(Number(metrics.meanLuminance), 0, 1),
      stdLuminance: clamp(Number(metrics.stdLuminance), 0, 0.5),
      avgRgb,
    }
  }
  const [r, g, b] = parseHex(fallbackHex)
  return {
    meanLuminance: relativeLuminanceRgb(r, g, b),
    stdLuminance: 0.16,
    avgRgb: [r, g, b],
  }
}

function packagePaletteBundle(candidates, metrics = null) {
  const safeList = Array.isArray(candidates) && candidates.length
    ? candidates
    : [buildMaterial3SchemeFromSeed('#6750A4', 'tonalSpot', 'seed-0')]
  const primary = safeList[0]
  return {
    version: 2,
    seed: primary.seed,
    light: primary.light,
    dark: primary.dark,
    swatches: primary.swatches,
    darkSwatches: primary.darkSwatches,
    orbLight: primary.orbLight,
    orbDark: primary.orbDark,
    candidates: safeList,
    metrics: normalizeImageMetrics(metrics, primary.seed),
  }
}

/**
 * Upgrade/normalize any persisted v1 or v2 wallpaper palette object so consumers
 * always have a valid 4-option AOSP candidates array.
 */
export function normalizeWallpaperPalette(raw) {
  if (!raw || typeof raw !== 'object') return null
  if (raw.version === 2 && Array.isArray(raw.candidates) && raw.candidates.length > 0) {
    const valid = raw.candidates.filter(c => c && c.light && c.dark && c.seed)
    if (valid.length > 0) {
      return {
        ...raw,
        candidates: valid,
        metrics: raw.metrics ? normalizeImageMetrics(raw.metrics, valid[0].seed) : null,
      }
    }
  }
  if (raw.seed) {
    return deriveMaterialPalette(raw.seed, raw.metrics || null)
  }
  return null
}

/**
 * AOSP Score.score()-inspired extraction from RGBA image pixels.
 * Builds a 360° perceptual hue histogram, computes 30° excited hue proportions,
 * scores chromatic clusters (70% excited proportion + chroma preference around 48),
 * selects up to 4 angularly separated seed colors (70° down to 15°), and pads
 * with AOSP Monet style variants if the wallpaper has fewer than 4 distinct hues.
 */
export function extractPaletteFromImageData(data, desiredCount = 4) {
  const huePopulation = new Float64Array(360)
  // 72 fine hue bins (5° each) track best representative chromatic color per angle
  const BIN_COUNT = 72
  const bins = Array.from({ length: BIN_COUNT }, () => ({
    weight: 0,
    count: 0,
    rSum: 0,
    gSum: 0,
    bSum: 0,
    cSum: 0,
    hSumSin: 0,
    hSumCos: 0,
  }))

  let chromaticPx = 0
  let totalR = 0
  let totalG = 0
  let totalB = 0
  let totalLum = 0
  let totalLumSq = 0
  let totalPx = 0

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]
    if (a < 160) continue
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    totalR += r
    totalG += g
    totalB += b
    const lum = relativeLuminanceRgb(r, g, b)
    totalLum += lum
    totalLumSq += lum * lum
    totalPx += 1

    const { h, c, tone } = rgbToPerceptual(r, g, b)
    if (tone < 10 || tone > 92 || c < 8) continue

    const deg = Math.floor(h) % 360
    huePopulation[deg] += 1
    chromaticPx += 1

    const binIdx = Math.floor(h / 5) % BIN_COUNT
    const toneWeight = 1 - Math.abs(tone - 52) / 62
    const chromaWeight = Math.max(0.15, Math.min(2.2, c / 38))
    const w = Math.max(0.05, toneWeight) * chromaWeight
    const bin = bins[binIdx]
    const rad = h * (Math.PI / 180)
    bin.weight += w
    bin.count += 1
    bin.rSum += r * w
    bin.gSum += g * w
    bin.bSum += b * w
    bin.cSum += c * w
    bin.hSumSin += Math.sin(rad) * w
    bin.hSumCos += Math.cos(rad) * w
  }

  const meanLuminance = totalPx > 0 ? totalLum / totalPx : 0.45
  const variance = totalPx > 0 ? Math.max(0, totalLumSq / totalPx - meanLuminance * meanLuminance) : 0.03
  const metrics = {
    meanLuminance: clamp(meanLuminance, 0, 1),
    stdLuminance: clamp(Math.sqrt(variance), 0, 0.5),
    avgRgb: totalPx > 0
      ? [Math.round(totalR / totalPx), Math.round(totalG / totalPx), Math.round(totalB / totalPx)]
      : [103, 80, 164],
  }

  if (chromaticPx < 8) {
    const fallbackHex = totalPx > 0
      ? toHex(totalR / totalPx, totalG / totalPx, totalB / totalPx)
      : '#6750A4'
    return deriveMaterialPalette(fallbackHex, metrics)
  }

  // AOSP excited proportions: sum population in [deg - 14, deg + 15]
  const excitedProportions = new Float64Array(360)
  for (let deg = 0; deg < 360; deg++) {
    let sum = 0
    for (let d = -14; d <= 15; d++) {
      sum += huePopulation[(deg + d + 360) % 360]
    }
    excitedProportions[deg] = sum / chromaticPx
  }

  const TARGET_CHROMA = 48
  const WEIGHT_PROPORTION = 0.7
  const WEIGHT_CHROMA_ABOVE = 0.3
  const WEIGHT_CHROMA_BELOW = 0.1

  const scoredBins = []
  for (let i = 0; i < BIN_COUNT; i++) {
    const bin = bins[i]
    if (bin.count < 3 || bin.weight <= 0) continue
    const avgC = bin.cSum / bin.weight
    if (avgC < 10) continue

    let avgH = Math.atan2(bin.hSumSin, bin.hSumCos) * (180 / Math.PI)
    if (avgH < 0) avgH += 360
    const deg = Math.round(avgH) % 360
    const proportion = excitedProportions[deg]
    if (proportion < 0.008) continue

    const proportionScore = proportion * 100 * WEIGHT_PROPORTION
    const chromaWeight = avgC < TARGET_CHROMA ? WEIGHT_CHROMA_BELOW : WEIGHT_CHROMA_ABOVE
    const chromaScore = (avgC - TARGET_CHROMA) * chromaWeight
    const score = proportionScore + chromaScore

    scoredBins.push({
      hue: avgH,
      chroma: avgC,
      score,
      hex: toHex(bin.rSum / bin.weight, bin.gSum / bin.weight, bin.bSum / bin.weight),
    })
  }

  scoredBins.sort((a, b) => b.score - a.score)

  if (!scoredBins.length) {
    const fallbackHex = totalPx > 0
      ? toHex(totalR / totalPx, totalG / totalPx, totalB / totalPx)
      : '#6750A4'
    return deriveMaterialPalette(fallbackHex, metrics)
  }

  // AOSP angular separation selection: try wide separation (70°) down to 15°
  const chosenSeeds = []
  for (let minAngle = 70; minAngle >= 15; minAngle -= 5) {
    chosenSeeds.length = 0
    for (const item of scoredBins) {
      const tooClose = chosenSeeds.some(sel => hueDistance(sel.hue, item.hue) < minAngle)
      if (!tooClose) {
        chosenSeeds.push(item)
        if (chosenSeeds.length >= desiredCount) break
      }
    }
    if (chosenSeeds.length >= desiredCount) break
  }

  const candidates = chosenSeeds.map((seedItem, idx) =>
    buildMaterial3SchemeFromSeed(seedItem.hex, 'tonalSpot', `seed-${idx}`)
  )

  // If the wallpaper has fewer than 4 distinct hues (e.g., monochrome or duo-tone image),
  // supplement with AOSP Monet style variants of the top seed(s) so users always have
  // 4 distinct Material You circular options to choose from.
  const fallbackVariants = ['vibrant', 'expressive', 'neutral']
  const baseSeedHex = chosenSeeds[0].hex
  let variantIdx = 0
  while (candidates.length < desiredCount && variantIdx < fallbackVariants.length) {
    const variant = fallbackVariants[variantIdx++]
    candidates.push(buildMaterial3SchemeFromSeed(baseSeedHex, variant, `variant-${variant}`))
  }

  return packagePaletteBundle(candidates.slice(0, desiredCount), metrics)
}

/**
 * Load an image Blob/File or object URL into a small offscreen canvas and
 * extract an AOSP Material You multi-option palette bundle.
 */
export function extractWallpaperPalette(source) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    let revokeUrl = null
    if (source instanceof Blob) {
      revokeUrl = URL.createObjectURL(source)
      img.src = revokeUrl
    } else if (typeof source === 'string') {
      img.crossOrigin = 'anonymous'
      img.src = source
    } else {
      reject(new Error('Unsupported image source'))
      return
    }

    const cleanup = () => {
      if (revokeUrl) URL.revokeObjectURL(revokeUrl)
    }

    img.onload = () => {
      try {
        const size = 128
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) {
          cleanup()
          resolve(deriveMaterialPalette('#6750A4'))
          return
        }
        ctx.drawImage(img, 0, 0, size, size)
        const { data } = ctx.getImageData(0, 0, size, size)
        cleanup()
        resolve(extractPaletteFromImageData(data, 4))
      } catch (err) {
        cleanup()
        reject(err)
      }
    }

    img.onerror = () => {
      cleanup()
      reject(new Error('Failed to decode wallpaper image'))
    }
  })
}
