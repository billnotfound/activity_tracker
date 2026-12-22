// Singleton auto-update client backed by /api/update/check, /api/update/status,
// and /api/update/apply (powered by embedded Git commit stamp + GitHub Releases).
import { computed, ref } from 'vue'

const DISMISSED_KEY = 'wta-dismissed-update-tag'

const versionInfo = ref(null)
const checkResult = ref(null)
const checking = ref(false)
const checkError = ref('')
const status = ref({
  state: 'idle', // idle | downloading | verifying | launching | launched | failed
  targetTag: '',
  bytesDownloaded: 0,
  totalBytes: null,
  progressPercent: null,
  error: null,
})
const restarting = ref(false)
const updateCompleted = ref(false)
const dismissedTag = ref(typeof localStorage !== 'undefined' ? (localStorage.getItem(DISMISSED_KEY) || '') : '')

let initializedAutoCheck = false
let autoCheckTimer = null
let statusPollTimer = null
let reconnectPollTimer = null
let apiBaseCached = ''

function normalizeApiBase(apiBase) {
  return String(apiBase || '').replace(/\/+$/, '')
}

function normalizeCheckResult(raw) {
  if (!raw || typeof raw !== 'object') return null
  const statusStr = String(raw.status || '')
  const current = raw.current && typeof raw.current === 'object' ? raw.current : {}
  const latest = raw.latest && typeof raw.latest === 'object' ? raw.latest : {}
  const isAvailable = statusStr === 'updateAvailable' || Boolean(raw.updateAvailable)
  const isAheadStatus = statusStr === 'aheadOfRelease' || raw.comparisonStatus === 'ahead'
  const isUnavailable = statusStr === 'unavailable'
  const latestTag = latest.tag || raw.latestTag || ''
  return {
    ...raw,
    status: statusStr || (isAvailable ? 'updateAvailable' : isAheadStatus ? 'aheadOfRelease' : 'upToDate'),
    updateAvailable: isAvailable,
    comparisonStatus: isAheadStatus ? 'ahead' : isAvailable ? 'behind' : (raw.comparisonStatus || 'equal'),
    currentVersion: current.version || raw.currentVersion || '',
    currentCommit: current.gitCommit || raw.currentCommit || '',
    latestTag,
    latestCommit: latest.commit || raw.latestCommit || '',
    releaseUrl: latest.releaseUrl || raw.releaseUrl || '',
    releaseNotes: latest.notes ?? raw.releaseNotes ?? '',
    canAutoUpdate: Boolean(latest.downloadUrl || raw.canAutoUpdate),
    aheadBy: typeof raw.aheadBy === 'number' ? raw.aheadBy : 0,
    behindBy: typeof raw.behindBy === 'number' ? raw.behindBy : 0,
    error: raw.error || (isUnavailable ? (raw.errorCode || 'unavailable') : ''),
  }
}

function normalizeApplyStatus(s, fallbackTag = '') {
  if (!s || typeof s !== 'object') {
    return {
      state: 'idle',
      targetTag: fallbackTag,
      bytesDownloaded: 0,
      totalBytes: null,
      progressPercent: null,
      error: null,
    }
  }
  return {
    state: s.phase || s.state || 'idle',
    targetTag: s.targetTag || fallbackTag || '',
    bytesDownloaded: s.downloadedBytes ?? s.bytesDownloaded ?? 0,
    totalBytes: s.totalBytes ?? null,
    progressPercent: s.percent ?? s.progressPercent ?? null,
    error: s.error || null,
  }
}

async function fetchVersion(apiBase) {
  const base = normalizeApiBase(apiBase)
  try {
    const r = await fetch(`${base}/api/version`, { cache: 'no-store' })
    if (r.ok) {
      const data = await r.json()
      versionInfo.value = data
      return data
    }
  } catch {
    // Ignore transient offline error
  }
  return null
}

async function checkForUpdate(apiBase = apiBaseCached, { force = false } = {}) {
  const base = normalizeApiBase(apiBase || apiBaseCached)
  apiBaseCached = base
  if (checking.value) return checkResult.value
  checking.value = true
  checkError.value = ''
  try {
    const qs = force ? '?force=true' : ''
    const r = await fetch(`${base}/api/update/check${qs}`, { cache: 'no-store' })
    if (!r.ok) {
      checkError.value = `HTTP ${r.status}`
      return null
    }
    const raw = await r.json()
    const data = normalizeCheckResult(raw)
    checkResult.value = data
    if (data?.error) {
      checkError.value = data.error
    }
    if (data?.latestTag && dismissedTag.value && dismissedTag.value !== data.latestTag) {
      dismissedTag.value = ''
      try { localStorage.removeItem(DISMISSED_KEY) } catch {}
    }
    return data
  } catch (e) {
    checkError.value = e?.message || 'network'
    return null
  } finally {
    checking.value = false
  }
}

async function pollStatus(apiBase) {
  const base = normalizeApiBase(apiBase || apiBaseCached)
  try {
    const r = await fetch(`${base}/api/update/status`, { cache: 'no-store' })
    if (!r.ok) return
    const s = normalizeApplyStatus(await r.json(), status.value.targetTag)
    status.value = s
    if (s.state === 'downloading' || s.state === 'verifying' || s.state === 'launching') {
      statusPollTimer = setTimeout(() => pollStatus(base), 450)
    } else if (s.state === 'launched') {
      startReconnectWatch(base)
    }
  } catch {
    // Backend may have just stopped for installer replacement
    if (status.value.state === 'launching' || status.value.state === 'launched') {
      startReconnectWatch(base)
    }
  }
}

function startReconnectWatch(apiBase) {
  clearTimeout(statusPollTimer)
  statusPollTimer = null
  if (restarting.value) return
  restarting.value = true
  const prevCommit = checkResult.value?.currentCommit || versionInfo.value?.gitCommit || ''
  const startedAt = Date.now()

  const tick = async () => {
    if (Date.now() - startedAt > 90_000) {
      restarting.value = false
      return
    }
    const info = await fetchVersion(apiBase)
    if (info && (!prevCommit || info.gitCommit !== prevCommit || Date.now() - startedAt > 8000)) {
      restarting.value = false
      updateCompleted.value = true
      setTimeout(() => {
        if (typeof window !== 'undefined') window.location.reload()
      }, 900)
      return
    }
    reconnectPollTimer = setTimeout(tick, 1500)
  }

  reconnectPollTimer = setTimeout(tick, 2200)
}

async function applyUpdate(apiBase = apiBaseCached) {
  const base = normalizeApiBase(apiBase || apiBaseCached)
  apiBaseCached = base
  clearTimeout(statusPollTimer)
  clearTimeout(reconnectPollTimer)
  restarting.value = false
  updateCompleted.value = false
  try {
    const r = await fetch(`${base}/api/update/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag: checkResult.value?.latestTag || null }),
    })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) {
      status.value = {
        ...status.value,
        state: 'failed',
        error: data.error || `HTTP ${r.status}`,
      }
      return false
    }
    const next = normalizeApplyStatus(data, checkResult.value?.latestTag || '')
    status.value = {
      ...next,
      state: next.state === 'idle' ? 'downloading' : next.state,
      progressPercent: next.progressPercent ?? 0,
    }
    statusPollTimer = setTimeout(() => pollStatus(base), 350)
    return true
  } catch (e) {
    status.value = {
      ...status.value,
      state: 'failed',
      error: e?.message || 'network',
    }
    return false
  }
}

function dismissPrompt() {
  const tag = checkResult.value?.latestTag || ''
  dismissedTag.value = tag
  try {
    if (tag) localStorage.setItem(DISMISSED_KEY, tag)
  } catch {}
}

function scheduleInitialCheck(apiBase) {
  apiBaseCached = normalizeApiBase(apiBase)
  if (initializedAutoCheck || typeof window === 'undefined') return
  initializedAutoCheck = true
  // Delay initial check until after initial page render & preloading settle
  autoCheckTimer = setTimeout(async () => {
    await fetchVersion(apiBaseCached)
    await checkForUpdate(apiBaseCached, { force: false })
  }, 2200)
}

const updateAvailable = computed(() =>
  Boolean(checkResult.value?.updateAvailable || checkResult.value?.status === 'updateAvailable')
)
const isAhead = computed(() =>
  checkResult.value?.status === 'aheadOfRelease' || checkResult.value?.comparisonStatus === 'ahead'
)
const isUpdating = computed(() =>
  restarting.value
  || ['downloading', 'verifying', 'launching', 'launched'].includes(status.value.state)
)
const showNavIndicator = computed(() =>
  isUpdating.value
  || updateCompleted.value
  || (updateAvailable.value && dismissedTag.value !== (checkResult.value?.latestTag || ''))
)

export function useAppUpdate(apiBase = '') {
  if (apiBase) apiBaseCached = normalizeApiBase(apiBase)
  return {
    versionInfo,
    checkResult,
    checking,
    checkError,
    status,
    restarting,
    updateCompleted,
    updateAvailable,
    isAhead,
    isUpdating,
    showNavIndicator,
    fetchVersion,
    checkForUpdate,
    applyUpdate,
    dismissPrompt,
    scheduleInitialCheck,
  }
}
