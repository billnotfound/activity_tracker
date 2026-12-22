// Browser viewport coordinate inference for desktop-synced wallpaper perspective.
// Exploits a universal property of desktop browsers: the bottom-right corner of
// the viewport normally has zero toolbar chrome (tabs/address/bookmarks live at
// top; vertical tabs/sidebars live on the left in Edge/Arc/Zen/Firefox/Vivaldi),
// while handling fullscreen, Windows maximized DWM invisible borders, top/left
// taskbars, multi-monitor coordinates, and wide right/bottom DevTools guards.

const DEFAULT_TOP_CHROME_FALLBACK = 88
const MAX_NORMAL_SIDEBAR_PX = 360
const MAX_NORMAL_TOP_CHROME_PX = 240

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val))
}

function detectBrowserFamily(ua = '') {
  const s = String(ua || '')
  if (/Edg\//i.test(s)) return 'edge'
  if (/Zen\//i.test(s)) return 'zen'
  if (/Arc\//i.test(s)) return 'arc'
  if (/Vivaldi\//i.test(s)) return 'vivaldi'
  if (/OPR\//i.test(s)) return 'opera'
  if (/Firefox\//i.test(s)) return 'firefox'
  if (/Chrome\//i.test(s)) return 'chrome'
  return 'generic'
}

/**
 * Resolve the physical monitor's top-left origin in screen CSS coordinates.
 * Distinguishes a primary-monitor left/top taskbar from a secondary monitor
 * placed at non-zero virtual desktop coordinates.
 */
function resolveMonitorOrigin(screenWidth, screenHeight, availLeft, availTop, availWidth, availHeight) {
  const missingW = Math.max(0, screenWidth - availWidth)
  const missingH = Math.max(0, screenHeight - availHeight)

  // If availLeft equals the horizontal taskbar thickness (e.g. left-docked taskbar on primary screen),
  // the wallpaper still begins at monitor coordinate 0, not availLeft.
  const monitorLeft = (availLeft > 0 && missingW > 0 && Math.abs(availLeft - missingW) <= 4)
    ? 0
    : availLeft
  const monitorTop = (availTop > 0 && missingH > 0 && Math.abs(availTop - missingH) <= 4)
    ? 0
    : availTop

  return { monitorLeft, monitorTop }
}

/**
 * Infer exact viewport coordinates relative to the current monitor's top-left
 * corner (where Windows draws the desktop wallpaper), plus a structured layout
 * summary for transparent display in Settings.
 */
export function inferBrowserViewportLayout(env, observedDwmBorder = null) {
  const innerWidth = Math.max(1, Number(env.innerWidth) || 1)
  const innerHeight = Math.max(1, Number(env.innerHeight) || 1)
  const outerWidth = Math.max(innerWidth, Number(env.outerWidth) || innerWidth)
  const outerHeight = Math.max(innerHeight, Number(env.outerHeight) || innerHeight)
  const screenX = Number.isFinite(Number(env.screenX)) ? Number(env.screenX) : 0
  const screenY = Number.isFinite(Number(env.screenY)) ? Number(env.screenY) : 0
  const screenWidth = Math.max(innerWidth, Number(env.screenWidth) || innerWidth)
  const screenHeight = Math.max(innerHeight, Number(env.screenHeight) || innerHeight)
  const availLeft = Number.isFinite(Number(env.availLeft)) ? Number(env.availLeft) : 0
  const availTop = Number.isFinite(Number(env.availTop)) ? Number(env.availTop) : 0
  const availWidth = Math.max(1, Number(env.availWidth) || screenWidth)
  const availHeight = Math.max(1, Number(env.availHeight) || screenHeight)
  const dpr = Math.max(0.5, Number(env.devicePixelRatio) || 1)
  const browser = detectBrowserFamily(env.userAgent)

  const { monitorLeft, monitorTop } = resolveMonitorOrigin(
    screenWidth, screenHeight, availLeft, availTop, availWidth, availHeight
  )

  const deltaW = Math.max(0, outerWidth - innerWidth)
  const deltaH = Math.max(0, outerHeight - innerHeight)

  // 1. Fullscreen (F11 / borderless kiosk): viewport fills entire monitor
  const isFullscreen =
    deltaW <= 2
    && deltaH <= 2
    && innerWidth >= screenWidth - 2
    && innerHeight >= screenHeight - 2
  if (isFullscreen) {
    return {
      x: 0,
      y: 0,
      sw: screenWidth,
      sh: screenHeight,
      chromeLeft: 0,
      chromeTop: 0,
      dwmBorder: 0,
      layout: 'fullscreen',
      browser,
    }
  }

  // 2. Maximized window on Windows 10/11:
  //    Windows places invisible DWM borders outside availWidth/availHeight
  //    (outerWidth = availWidth + 2*dwmX, screenX = availLeft - dwmX).
  const isMaximized =
    outerWidth >= availWidth - 4
    && outerHeight >= availHeight - 4
    && Math.abs(screenX - (availLeft - Math.max(0, (outerWidth - availWidth) / 2))) <= 12
    && Math.abs(screenY - (availTop - Math.max(0, (outerHeight - availHeight) / 2))) <= 12

  if (isMaximized) {
    const dwmX = Math.max(0, Math.round((outerWidth - availWidth) / 2))
    const dwmY = Math.max(0, Math.round((outerHeight - availHeight) / 2))
    const extraW = Math.max(0, availWidth - innerWidth)
    const extraH = Math.max(0, availHeight - innerHeight)

    let chromeLeft = 0
    let chromeTop = extraH
    let layout = 'standard'

    if (extraH > MAX_NORMAL_TOP_CHROME_PX) {
      // Bottom-docked DevTools or large bottom panel: cap top chrome so wallpaper stays aligned
      chromeTop = Math.min(extraH, DEFAULT_TOP_CHROME_FALLBACK)
      layout = 'bottomPanel'
    }

    if (extraW <= 20) {
      // Standard horizontal tab bar, no side panels (flush to monitor/avail edge)
      chromeLeft = Math.round(extraW / 2)
    } else if (extraW <= MAX_NORMAL_SIDEBAR_PX) {
      // Bottom-right anchor trick: viewport right edge touches availRight,
      // so vertical tabs / left sidebar (Edge/Arc/Zen/Firefox/Vivaldi) is exact to the pixel!
      chromeLeft = extraW
      layout = layout === 'bottomPanel' ? 'bottomPanel' : 'leftSidebar'
    } else {
      // Very wide horizontal chrome (>360px) is typically right-docked DevTools -> anchor left
      chromeLeft = 0
      layout = 'rightPanel'
    }

    const viewportLeft = availLeft + chromeLeft
    const viewportTop = availTop + chromeTop

    return {
      x: Math.round(viewportLeft - monitorLeft),
      y: Math.round(viewportTop - monitorTop),
      sw: screenWidth,
      sh: screenHeight,
      chromeLeft: Math.round(chromeLeft),
      chromeTop: Math.round(chromeTop),
      dwmBorder: dwmX || dwmY,
      layout,
      browser,
    }
  }

  // 3. Floating / Windowed browser:
  //    Self-calibrate Windows invisible DWM border when no sidebar is open (deltaW <= 22),
  //    else fall back to cached DWM border or standard Windows 10/11 border (~8px / dpr).
  const defaultDwm = Math.max(4, Math.min(10, Math.round(8 / Math.sqrt(dpr))))
  let dwmBorder = Number.isFinite(Number(observedDwmBorder)) && observedDwmBorder > 0
    ? Math.round(Number(observedDwmBorder))
    : defaultDwm

  const isStandardFloatingWidth = deltaW <= 22
  if (isStandardFloatingWidth && deltaW >= 2) {
    dwmBorder = Math.round(deltaW / 2)
  }

  const contentDeltaW = Math.max(0, deltaW - dwmBorder * 2)
  const contentDeltaH = Math.max(0, deltaH - dwmBorder)

  let chromeLeft
  let chromeTop
  let layout = 'standard'

  // Vertical: bottom-right anchor trick (bottom of browser has no toolbar, only bottom DWM border)
  if (contentDeltaH > MAX_NORMAL_TOP_CHROME_PX) {
    chromeTop = DEFAULT_TOP_CHROME_FALLBACK
    layout = 'bottomPanel'
  } else {
    chromeTop = contentDeltaH
  }

  // Horizontal: bottom-right anchor trick captures left vertical tabs/sidebar cleanly
  if (isStandardFloatingWidth) {
    chromeLeft = dwmBorder
  } else if (contentDeltaW <= MAX_NORMAL_SIDEBAR_PX) {
    // Viewport right edge aligns with window's inner right edge (outerWidth - dwmBorder)
    chromeLeft = outerWidth - dwmBorder - innerWidth
    layout = layout === 'bottomPanel' ? 'bottomPanel' : 'leftSidebar'
  } else {
    // Wide right panel (e.g. right-docked DevTools) -> anchor left
    chromeLeft = dwmBorder
    layout = 'rightPanel'
  }

  const viewportLeft = screenX + chromeLeft
  const viewportTop = screenY + chromeTop

  return {
    x: Math.round(viewportLeft - monitorLeft),
    y: Math.round(viewportTop - monitorTop),
    sw: screenWidth,
    sh: screenHeight,
    chromeLeft: Math.round(Math.max(0, chromeLeft - (isStandardFloatingWidth ? dwmBorder : 0))),
    chromeTop: Math.round(clamp(chromeTop, 0, screenHeight)),
    dwmBorder,
    layout,
    browser,
    monitorLeft,
    monitorTop,
    isMaximized: false,
    offsetFromWindowX: Math.round(chromeLeft),
    offsetFromWindowY: Math.round(chromeTop),
  }
}

const SESSION_DWM_KEY = 'wta-session-dwm-border'

function readSessionDwmBorder() {
  try {
    if (typeof sessionStorage === 'undefined') return null
    const raw = sessionStorage.getItem(SESSION_DWM_KEY)
    const n = Number(raw)
    return Number.isFinite(n) && n > 0 && n <= 16 ? n : null
  } catch {
    return null
  }
}

function writeSessionDwmBorder(border) {
  try {
    if (typeof sessionStorage === 'undefined') return
    if (Number.isFinite(border) && border > 0 && border <= 16) {
      sessionStorage.setItem(SESSION_DWM_KEY, String(Math.round(border)))
    }
  } catch {
    // Ignore storage restriction
  }
}

/**
 * Per-session browser layout cache: runs full layout inference once per session
 * (and only re-infers when window dimensions, screen resolution, or DPR change).
 * Pure window drags reuse the cached chrome offsets in O(1).
 */
export function createSessionLayoutTracker() {
  let lastSig = ''
  let cachedProfile = null
  let observedDwmBorder = readSessionDwmBorder()

  return function sampleViewport(win = typeof window !== 'undefined' ? window : null) {
    if (!win || !win.screen) {
      return { x: 0, y: 0, sw: 1920, sh: 1080, chromeLeft: 0, chromeTop: 0, dwmBorder: 0, layout: 'standard', browser: 'generic', layoutChanged: false }
    }

    const screen = win.screen
    const innerWidth = Math.max(1, win.innerWidth || 1)
    const innerHeight = Math.max(1, win.innerHeight || 1)
    const outerWidth = Math.max(innerWidth, win.outerWidth || innerWidth)
    const outerHeight = Math.max(innerHeight, win.outerHeight || innerHeight)
    const screenX = win.screenX ?? win.screenLeft ?? 0
    const screenY = win.screenY ?? win.screenTop ?? 0
    const screenWidth = Math.max(innerWidth, screen.width || innerWidth)
    const screenHeight = Math.max(innerHeight, screen.height || innerHeight)
    const availLeft = Number(screen.availLeft || 0)
    const availTop = Number(screen.availTop || 0)
    const availWidth = Math.max(1, screen.availWidth || screenWidth)
    const availHeight = Math.max(1, screen.availHeight || screenHeight)
    const dpr = Number(win.devicePixelRatio || 1)

    const isMaximizedHint = outerWidth >= availWidth - 4 && outerHeight >= availHeight - 4
    const sig = `${outerWidth}x${outerHeight}|${innerWidth}x${innerHeight}|${screenWidth}x${screenHeight}|${availLeft},${availTop},${availWidth}x${availHeight}|${dpr.toFixed(2)}|${isMaximizedHint ? 1 : 0}`

    let layoutChanged = false
    if (!cachedProfile || sig !== lastSig) {
      const inferred = inferBrowserViewportLayout({
        innerWidth,
        innerHeight,
        outerWidth,
        outerHeight,
        screenX,
        screenY,
        screenWidth,
        screenHeight,
        availLeft,
        availTop,
        availWidth,
        availHeight,
        devicePixelRatio: dpr,
        userAgent: win.navigator?.userAgent || '',
      }, observedDwmBorder)

      if (inferred.dwmBorder > 0 && inferred.dwmBorder <= 16) {
        observedDwmBorder = inferred.dwmBorder
        writeSessionDwmBorder(observedDwmBorder)
      }

      const { monitorLeft, monitorTop } = resolveMonitorOrigin(
        screenWidth, screenHeight, availLeft, availTop, availWidth, availHeight
      )

      const prevSummary = cachedProfile
        ? `${cachedProfile.layout}:${cachedProfile.chromeLeft}:${cachedProfile.chromeTop}`
        : ''
      const nextSummary = `${inferred.layout}:${inferred.chromeLeft}:${inferred.chromeTop}`
      layoutChanged = prevSummary !== nextSummary

      cachedProfile = {
        ...inferred,
        monitorLeft,
        monitorTop,
        isFullscreen: inferred.layout === 'fullscreen',
        isMaximized: isMaximizedHint && inferred.layout !== 'fullscreen',
        // Offset from window (screenX, screenY) to viewport top-left for floating drag fast-path
        windowToViewportX: inferred.x + monitorLeft - screenX,
        windowToViewportY: inferred.y + monitorTop - screenY,
      }
      lastSig = sig
    }

    // Fast path on drag without resize: reuse cached chrome offsets directly
    if (cachedProfile.isFullscreen || cachedProfile.isMaximized) {
      return { ...cachedProfile, layoutChanged }
    }

    const x = Math.round(screenX + cachedProfile.windowToViewportX - cachedProfile.monitorLeft)
    const y = Math.round(screenY + cachedProfile.windowToViewportY - cachedProfile.monitorTop)
    return {
      ...cachedProfile,
      x,
      y,
      layoutChanged,
    }
  }
}
