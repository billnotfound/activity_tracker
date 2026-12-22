// Client-side build-hash freshness guard.
// Compares the bundle's embedded __APP_BUILD_HASH__ against /build-manifest.json
// (served with Cache-Control: no-store) on startup, tab restore, and Vite chunk
// preload errors so upgraded Web UI builds refresh automatically even if an old
// tab was kept open or served from browser cache.

const RELOAD_GUARD_KEY = 'wta-reloaded-for-hash'
const MIN_CHECK_INTERVAL_MS = 15_000

let lastCheckAt = 0
let inFlight = false
let initialized = false

function currentBuildHash() {
  return typeof __APP_BUILD_HASH__ === 'string' ? __APP_BUILD_HASH__ : ''
}

function reloadOnceForHash(targetHash) {
  if (typeof window === 'undefined' || !targetHash) return
  try {
    if (sessionStorage.getItem(RELOAD_GUARD_KEY) === targetHash) return
    sessionStorage.setItem(RELOAD_GUARD_KEY, targetHash)
  } catch {
    // Proceed even if sessionStorage is restricted
  }
  // Cache-busting navigation ensures even stubborn proxy/browser HTML caches refresh cleanly.
  const url = new URL(window.location.href)
  url.searchParams.set('_h', targetHash.slice(0, 8))
  window.location.replace(url.toString())
}

function stripReloadQueryParam() {
  if (typeof window === 'undefined') return
  try {
    const url = new URL(window.location.href)
    if (url.searchParams.has('_h')) {
      url.searchParams.delete('_h')
      window.history.replaceState(window.history.state, '', url.toString())
    }
  } catch {}
}

export async function checkBuildFreshness({ force = false } = {}) {
  if (import.meta.env.DEV || typeof window === 'undefined' || inFlight) return false
  const localHash = currentBuildHash()
  if (!localHash) return false

  const now = Date.now()
  if (!force && now - lastCheckAt < MIN_CHECK_INTERVAL_MS) return false
  lastCheckAt = now
  inFlight = true

  try {
    const resp = await fetch(`/build-manifest.json?t=${now}`, { cache: 'no-store' })
    if (!resp.ok) return false
    const data = await resp.json().catch(() => null)
    const serverHash = typeof data?.hash === 'string' ? data.hash.trim() : ''
    if (serverHash && serverHash !== localHash) {
      reloadOnceForHash(serverHash)
      return true
    }
    try {
      if (sessionStorage.getItem(RELOAD_GUARD_KEY) === localHash) {
        sessionStorage.removeItem(RELOAD_GUARD_KEY)
      }
    } catch {}
    return false
  } catch {
    return false
  } finally {
    inFlight = false
  }
}

export function initBuildFreshnessCheck() {
  if (initialized || import.meta.env.DEV || typeof window === 'undefined') return
  initialized = true
  stripReloadQueryParam()

  // Initial check runs shortly after mount so it never blocks first paint.
  setTimeout(() => { void checkBuildFreshness({ force: true }) }, 800)

  // Re-check when returning to a long-lived tab or restoring from browser bfcache.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void checkBuildFreshness({ force: true })
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void checkBuildFreshness()
  })

  // If a lazy route chunk vanished because the backend was upgraded while this
  // tab stayed open, verify the build manifest and reload cleanly.
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault()
    void checkBuildFreshness({ force: true })
  })
}
