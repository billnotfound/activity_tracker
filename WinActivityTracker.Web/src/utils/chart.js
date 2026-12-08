export function mergePixelIntervals(intervals) {
  if (!intervals.length) return []
  intervals.sort((left, right) => left[0] - right[0])
  const merged = []
  let current = intervals[0]
  for (let index = 1; index < intervals.length; index++) {
    const interval = intervals[index]
    if (interval[0] <= current[1]) {
      if (interval[1] > current[1]) current[1] = interval[1]
    } else {
      merged.push(current)
      current = interval
    }
  }
  merged.push(current)
  return merged
}

export function withAlpha(color, alpha) {
  if (!color) return `rgba(128, 128, 128, ${alpha})`
  const hexMatch = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hexMatch) {
    const hex = hexMatch[1].length === 3
      ? hexMatch[1].split('').map(character => character + character).join('')
      : hexMatch[1]
    const value = parseInt(hex, 16)
    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`
  }
  const rgbMatch = color.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (rgbMatch) return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`
  return `rgba(128, 128, 128, ${alpha})`
}

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function linearToSrgb(c) {
  const clamped = Math.max(0, Math.min(1, c))
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * (clamped ** (1 / 2.4)) - 0.055
}

function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r)
  const lg = srgbToLinear(g)
  const lb = srgbToLinear(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ]
}

function oklabToLinearRgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b
  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_
  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ]
}

function isInSrgbGamut(rgb) {
  return rgb[0] >= -1e-4 && rgb[0] <= 1.0001
    && rgb[1] >= -1e-4 && rgb[1] <= 1.0001
    && rgb[2] >= -1e-4 && rgb[2] <= 1.0001
}

function oklchToHex(L, C, H) {
  const cosH = Math.cos(H)
  const sinH = Math.sin(H)
  let rgb = oklabToLinearRgb(L, C * cosH, C * sinH)
  // 超出 sRGB 色域时在固定明度与色相下二分收敛色度，避免直接裁剪通道导致偏色
  if (!isInSrgbGamut(rgb)) {
    let lo = 0
    let hi = C
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) * 0.5
      const candidate = oklabToLinearRgb(L, mid * cosH, mid * sinH)
      if (isInSrgbGamut(candidate)) {
        lo = mid
        rgb = candidate
      } else {
        hi = mid
      }
    }
  }
  const channels = rgb.map(v => Math.round(linearToSrgb(v) * 255).toString(16).padStart(2, '0'))
  return `#${channels.join('').toUpperCase()}`
}

/**
 * 在 OKLCH 空间柔化图表色块颜色，保留各应用原有色相便于辨认。
 * 后端从应用图标提取的主色往往带极高饱和度（如 #07C160、#A259FF）或偏暗灰阶（如 #4C566A），
 * 直接画在时间线和环图上会显得刺眼跳跃；按明暗模式收敛到相近的感知明度与克制色度后整体更协调。
 */
export function harmonizeChartColor(color, isDark = false) {
  const hexMatch = String(color || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!hexMatch) return color
  const full = hexMatch[1].length === 3
    ? hexMatch[1].split('').map(c => c + c).join('')
    : hexMatch[1]
  const value = parseInt(full, 16)
  const [L, a, b] = rgbToOklab(
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  )
  const C = Math.hypot(a, b)
  const H = Math.atan2(b, a)

  const clampedL = Math.max(0.35, Math.min(0.85, L))
  const targetL = isDark
    ? 0.67 + (clampedL - 0.58) * 0.20
    : 0.59 + (clampedL - 0.58) * 0.24

  let targetC = C
  if (C >= 0.02) {
    const knee = isDark ? 0.108 : 0.115
    const maxC = isDark ? 0.148 : 0.158
    const slope = isDark ? 0.30 : 0.32
    targetC = C > knee ? Math.min(maxC, knee + (C - knee) * slope) : C
  }

  return oklchToHex(targetL, targetC, H)
}
