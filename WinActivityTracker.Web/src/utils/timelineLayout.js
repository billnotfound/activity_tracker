// History timeline horizontal zebra stripes & contrast-aware row ordering.
// Keeps every process locked to a single row while shifting rows that clash
// with their default stripe tone onto an adjacent contrasting stripe, keeping
// longer-duration processes as close to the bottom (row 0) as possible.

import { contrastRatioLuminance, parseHex, relativeLuminanceRgb } from './wallpaperPalette.js'

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v))
}

/**
 * Parse hex (#rgb, #rrggbb) or rgb()/rgba() CSS strings into [r, g, b, a].
 */
export function parseCssColor(input, fallback = [128, 128, 128, 1]) {
  if (!input || typeof input !== 'string') return [...fallback]
  const str = input.trim()
  if (str.startsWith('#')) {
    const clean = str.slice(1)
    if (clean.length === 3) {
      return [
        parseInt(clean[0] + clean[0], 16),
        parseInt(clean[1] + clean[1], 16),
        parseInt(clean[2] + clean[2], 16),
        1,
      ]
    }
    if (clean.length >= 6) {
      const [r, g, b] = parseHex('#' + clean.slice(0, 6))
      const a = clean.length === 8 ? parseInt(clean.slice(6, 8), 16) / 255 : 1
      return [r, g, b, Number.isFinite(a) ? a : 1]
    }
  }
  const match = str.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i)
  if (match) {
    const r = clamp(Math.round(Number(match[1])), 0, 255)
    const g = clamp(Math.round(Number(match[2])), 0, 255)
    const b = clamp(Math.round(Number(match[3])), 0, 255)
    let a = 1
    if (match[4] !== undefined) {
      a = match[4].endsWith('%') ? Number(match[4].slice(0, -1)) / 100 : Number(match[4])
    }
    return [r, g, b, clamp(Number.isFinite(a) ? a : 1, 0, 1)]
  }
  return [...fallback]
}

export function alphaCompositeRgb(fgRgb, fgAlpha, bgRgb) {
  const a = clamp(Number(fgAlpha) || 0, 0, 1)
  return [
    Math.round(fgRgb[0] * a + bgRgb[0] * (1 - a)),
    Math.round(fgRgb[1] * a + bgRgb[1] * (1 - a)),
    Math.round(fgRgb[2] * a + bgRgb[2] * (1 - a)),
  ]
}

function srgbChannelToLinear(c) {
  const s = clamp(c, 0, 255) / 255
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}

/**
 * Convert sRGB [0..255] to Björn Ottosson's OKLab (L, a, b) for accurate
 * perceptual color distance between app bars and timeline stripes.
 */
export function rgbToOklab(r, g, b) {
  const lr = srgbChannelToLinear(r)
  const lg = srgbChannelToLinear(g)
  const lb = srgbChannelToLinear(b)

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)

  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ]
}

export function oklabDistanceRgb(rgbA, rgbB) {
  const [L1, a1, b1] = rgbToOklab(rgbA[0], rgbA[1], rgbA[2])
  const [L2, a2, b2] = rgbToOklab(rgbB[0], rgbB[1], rgbB[2])
  return Math.hypot(L1 - L2, a1 - a2, b1 - b2)
}

export function contrastRatioRgb(rgbA, rgbB) {
  return contrastRatioLuminance(
    relativeLuminanceRgb(rgbA[0], rgbA[1], rgbA[2]),
    relativeLuminanceRgb(rgbB[0], rgbB[1], rgbB[2]),
  )
}

function rgbaStr(rgb, alpha) {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(alpha, 0, 1).toFixed(3)})`
}

/**
 * Compute alternating horizontal stripe colors (even row 0, odd row 1) for ECharts
 * yAxis.splitArea plus their true composited background RGBs behind the timeline bars.
 */
export function computeTimelineStripes({
  isDark = false,
  cardColor = null,
  groundColor = null,
  surfaceTransparency = 0,
  hasWallpaper = false,
  wallpaperDimPct = 18,
  wallpaperMetrics = null,
} = {}) {
  const sTr = clamp(Number(surfaceTransparency) || 0, 0, 100)
  const cardRgb = parseCssColor(cardColor, isDark ? [43, 43, 43, 1] : [255, 255, 255, 1]).slice(0, 3)
  const groundRgb = parseCssColor(groundColor, isDark ? [24, 26, 30, 1] : [243, 245, 248, 1]).slice(0, 3)

  let backdropRgb = groundRgb
  if (hasWallpaper) {
    const dim = clamp(Number(wallpaperDimPct) || 0, 0, 75) / 100
    const avg = Array.isArray(wallpaperMetrics?.avgRgb) && wallpaperMetrics.avgRgb.length >= 3
      ? wallpaperMetrics.avgRgb
      : (isDark ? [28, 34, 46] : [188, 198, 212])
    backdropRgb = [
      Math.round(clamp(avg[0], 0, 255) * (1 - dim)),
      Math.round(clamp(avg[1], 0, 255) * (1 - dim)),
      Math.round(clamp(avg[2], 0, 255) * (1 - dim)),
    ]
  }

  const cardAlpha = (100 - sTr) / 100
  const baseRgb = alphaCompositeRgb(cardRgb, cardAlpha, backdropRgb)
  const isTransparentMode = (hasWallpaper && sTr >= 8) || sTr >= 16

  let evenOverlayRgb
  let evenOverlayAlpha
  let oddOverlayRgb
  let oddOverlayAlpha

  if (isTransparentMode) {
    // Translucent dark/light alternating scrim masks so wallpaper stays visible
    // while giving dark bars and light bars distinct contrasting lanes.
    const t = clamp((sTr - 6) / 94, 0, 1)
    if (isDark) {
      evenOverlayRgb = [6, 10, 18]
      evenOverlayAlpha = 0.24 + t * 0.22
      oddOverlayRgb = [248, 250, 255]
      oddOverlayAlpha = 0.065 + t * 0.115
    } else {
      evenOverlayRgb = [255, 255, 255]
      evenOverlayAlpha = 0.34 + t * 0.22
      oddOverlayRgb = [15, 23, 42]
      oddOverlayAlpha = 0.14 + t * 0.20
    }
  } else if (isDark) {
    // Opaque dark mode: subtle deeper vs lifted lanes
    evenOverlayRgb = [0, 0, 0]
    evenOverlayAlpha = 0.25
    oddOverlayRgb = [255, 255, 255]
    oddOverlayAlpha = 0.075
  } else {
    // Opaque light mode: crisp bright vs cool tinted lanes
    evenOverlayRgb = [255, 255, 255]
    evenOverlayAlpha = 0.45
    oddOverlayRgb = [15, 23, 42]
    oddOverlayAlpha = 0.125
  }

  const evenEffectiveRgb = alphaCompositeRgb(evenOverlayRgb, evenOverlayAlpha, baseRgb)
  const oddEffectiveRgb = alphaCompositeRgb(oddOverlayRgb, oddOverlayAlpha, baseRgb)
  const cssColors = [
    rgbaStr(evenOverlayRgb, evenOverlayAlpha),
    rgbaStr(oddOverlayRgb, oddOverlayAlpha),
  ]

  const q = rgb => rgb.map(v => Math.round(v / 8)).join(',')
  const signature = `${isDark ? 'd' : 'l'}|${isTransparentMode ? 't' : 'o'}|${q(evenEffectiveRgb)}|${q(oddEffectiveRgb)}`

  return {
    cssColors,
    effectiveRgbs: [evenEffectiveRgb, oddEffectiveRgb],
    baseRgb,
    isTransparentMode,
    signature,
  }
}

/**
 * Evaluate how well a bar color stands out against a stripe background RGB.
 */
export function evaluateBarStripeContrast(barColor, stripeRgb) {
  const barRgb = Array.isArray(barColor) ? barColor : parseCssColor(barColor, [107, 127, 215, 1]).slice(0, 3)
  const cr = contrastRatioRgb(barRgb, stripeRgb)
  const okDist = oklabDistanceRgb(barRgb, stripeRgb)
  const clarity = Math.min(1, Math.max(0, (cr - 1) / 3.0)) * 0.55
    + Math.min(1, Math.max(0, okDist / 0.24)) * 0.45
  const isClose = (cr < 2.25 && okDist < 0.22) || okDist < 0.125 || cr < 1.55
  return { cr, okDist, clarity, isClose }
}

/**
 * Compute penalty for placing a process bar on stripe parity `parity` (0 or 1).
 * Returns 0 if the bar already has good contrast OR if the opposite stripe is
 * not meaningfully better.
 */
export function computeStripeClashPenalty(barColor, parity, stripeEffectiveRgbs) {
  if (!Array.isArray(stripeEffectiveRgbs) || stripeEffectiveRgbs.length < 2) return 0
  const cur = evaluateBarStripeContrast(barColor, stripeEffectiveRgbs[parity & 1])
  if (!cur.isClose) return 0
  const alt = evaluateBarStripeContrast(barColor, stripeEffectiveRgbs[(parity ^ 1) & 1])
  const improvement = alt.clarity - cur.clarity
  if (improvement <= 0.04) return 0
  return 4.0 + improvement * 24.0
}

/**
 * Returns an optional subtle hairline stroke if a bar STILL has low contrast
 * against its assigned stripe (e.g. a mid-gray icon on a mid-gray wallpaper).
 */
export function getBarContrastBorder(barColor, stripeRgb) {
  if (!stripeRgb) return null
  const { cr, okDist } = evaluateBarStripeContrast(barColor, stripeRgb)
  if (cr >= 2.0 || okDist >= 0.16) return null
  const stripeLum = relativeLuminanceRgb(stripeRgb[0], stripeRgb[1], stripeRgb[2])
  return {
    borderColor: stripeLum > 0.32 ? 'rgba(15, 23, 42, 0.34)' : 'rgba(248, 250, 252, 0.38)',
    borderWidth: 1,
  }
}

/**
 * Exact Kuhn-Munkres (Hungarian) algorithm for minimum-cost square assignment.
 * Input: N x N cost matrix (0-indexed). Returns array `rowOf[i] = j`.
 */
function solveHungarian(cost) {
  const n = cost.length
  if (n === 0) return []
  const u = new Float64Array(n + 1)
  const v = new Float64Array(n + 1)
  const p = new Int32Array(n + 1)
  const way = new Int32Array(n + 1)

  for (let i = 1; i <= n; i++) {
    p[0] = i
    let j0 = 0
    const minv = new Float64Array(n + 1)
    minv.fill(Infinity)
    const used = new Uint8Array(n + 1)
    do {
      used[j0] = 1
      const i0 = p[j0]
      let delta = Infinity
      let j1 = 0
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j]
        if (cur < minv[j]) {
          minv[j] = cur
          way[j] = j0
        }
        if (minv[j] < delta) {
          delta = minv[j]
          j1 = j
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta
          v[j] -= delta
        } else {
          minv[j] -= delta
        }
      }
      j0 = j1
    } while (p[j0] !== 0)
    do {
      const j1 = way[j0]
      p[j0] = p[j1]
      j0 = j1
    } while (j0 !== 0)
  }

  const assignment = new Array(n)
  for (let j = 1; j <= n; j++) {
    if (p[j] > 0) assignment[p[j] - 1] = j - 1
  }
  return assignment
}

/**
 * Reorder ranked process list (index 0 = longest duration = bottom row) to avoid
 * placing process bars on stripes whose effective color is too close to the bar,
 * while strictly keeping displacement small so longer-used apps stay near the bottom.
 */
export function optimizeTimelineRowOrder(rankedProcesses, colorMap, stripeEffectiveRgbs, options = {}) {
  const n = Array.isArray(rankedProcesses) ? rankedProcesses.length : 0
  const maxDisplacement = options.maxDisplacement ?? 2
  const processToRow = new Map()

  if (n <= 1 || !Array.isArray(stripeEffectiveRgbs) || stripeEffectiveRgbs.length < 2) {
    const ordered = rankedProcesses ? [...rankedProcesses] : []
    ordered.forEach((proc, idx) => processToRow.set(proc, idx))
    return { orderedProcesses: ordered, processToRow, movedCount: 0 }
  }

  const penalties = rankedProcesses.map((proc) => {
    const color = colorMap?.[proc] || '#6B7FD7'
    return [
      computeStripeClashPenalty(color, 0, stripeEffectiveRgbs),
      computeStripeClashPenalty(color, 1, stripeEffectiveRgbs),
    ]
  })

  // Fast path: if no process clashes with its default stripe, preserve exact duration rank!
  let anyDefaultClash = false
  for (let i = 0; i < n; i++) {
    if (penalties[i][i & 1] > 0) {
      anyDefaultClash = true
      break
    }
  }
  if (!anyDefaultClash) {
    const ordered = [...rankedProcesses]
    ordered.forEach((proc, idx) => processToRow.set(proc, idx))
    return { orderedProcesses: ordered, processToRow, movedCount: 0 }
  }

  const BIG_COST = 1e5
  let rowForRank

  if (n <= 40) {
    const cost = Array.from({ length: n }, (_, i) => {
      // Bottom rows (longer duration) carry slightly higher displacement weight
      const bottomBias = 1 - i / Math.max(1, n)
      return Array.from({ length: n }, (_, j) => {
        const d = Math.abs(j - i)
        if (d > maxDisplacement) return BIG_COST + d * 100
        let dispCost = 0
        if (d === 1) {
          dispCost = 1.2 + 0.35 * bottomBias
        } else if (d === 2) {
          dispCost = 4.6 + 0.55 * bottomBias
        } else if (d > 2) {
          dispCost = d * d * 2.2
        }
        return penalties[i][j & 1] + dispCost
      })
    })
    rowForRank = solveHungarian(cost)
  } else {
    // Greedy adjacent swap fallback for unusually large lists
    const order = rankedProcesses.map((_, idx) => idx)
    for (let i = 0; i < n - 1; i++) {
      const a = order[i]
      const b = order[i + 1]
      const keepCost = penalties[a][i & 1] + penalties[b][(i + 1) & 1]
      const swapCost = penalties[a][(i + 1) & 1] + penalties[b][i & 1] + 2.6
      if (swapCost < keepCost) {
        order[i] = b
        order[i + 1] = a
        i++
      }
    }
    rowForRank = new Array(n)
    order.forEach((origRank, row) => { rowForRank[origRank] = row })
  }

  const orderedProcesses = new Array(n)
  let movedCount = 0
  for (let i = 0; i < n; i++) {
    const row = rowForRank[i]
    orderedProcesses[row] = rankedProcesses[i]
    processToRow.set(rankedProcesses[i], row)
    if (row !== i) movedCount++
  }

  return { orderedProcesses, processToRow, movedCount }
}

/**
 * Pick the best free row for a newly placed process in multi-day (`useDailyTop`) mode,
 * staying close to its rank while preferring a contrasting stripe parity.
 */
export function pickContrastingDailyRow(rank, barColor, usedRows, stripeEffectiveRgbs, maxRows = 15) {
  const limit = Math.max(maxRows, rank + 4)
  let bestRow = -1
  let bestScore = Infinity

  // Check nearby free rows first (within distance 3 of duration rank)
  for (let row = Math.max(0, rank - 3); row < limit; row++) {
    if (usedRows.has(row)) continue
    const d = Math.abs(row - rank)
    if (d > 3 && bestRow !== -1) continue
    const clash = computeStripeClashPenalty(barColor, row & 1, stripeEffectiveRgbs)
    const disp = d === 0 ? 0 : d === 1 ? 1.25 : d === 2 ? 4.2 : 7.5 + (d - 3) * 2.5
    const score = clash + disp
    if (score < bestScore) {
      bestScore = score
      bestRow = row
    }
  }

  if (bestRow !== -1) return bestRow

  // Fallback: lowest free row, slightly preferring contrasting parity among the first 2 free slots
  let firstFree = 0
  while (usedRows.has(firstFree)) firstFree++
  let secondFree = firstFree + 1
  while (usedRows.has(secondFree)) secondFree++

  const c1 = computeStripeClashPenalty(barColor, firstFree & 1, stripeEffectiveRgbs)
  const c2 = computeStripeClashPenalty(barColor, secondFree & 1, stripeEffectiveRgbs)
  if (c2 + 1.5 < c1 && secondFree - firstFree <= 2) return secondFree
  return firstFree
}
