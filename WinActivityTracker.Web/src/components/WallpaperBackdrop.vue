<!--
  GPU-composited fixed background layer for custom wallpapers, high-FPS (30–60fps)
  WebSocket live desktop wallpaper streaming with idle & background auto-pause,
  desktop-coordinate Mica alignment, and Fluent ambient light.
  Keeps `body` free of `background-attachment: fixed` for smooth scrolling.
-->
<template>
  <div class="app-wallpaper-backdrop" :class="{ 'has-wallpaper': Boolean(hasWallpaper && wallpaperUrl) }" aria-hidden="true">
    <div v-if="hasWallpaper && wallpaperUrl" class="wallpaper-image-layer">
      <img
        :src="wallpaperUrl"
        alt=""
        class="wallpaper-img"
        :class="{ 'desktop-synced': desktopWindowSync }"
        :style="desktopSyncStyle"
        decoding="async"
      />
      <canvas
        v-show="liveCanvasReady"
        ref="liveCanvasRef"
        class="wallpaper-img wallpaper-live-canvas"
        :class="{ 'desktop-synced': desktopWindowSync }"
        :style="desktopSyncStyle"
      ></canvas>
      <div class="wallpaper-scrim"></div>
    </div>
    <div v-else class="ambient-backdrop-layer"></div>
  </div>
</template>

<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useBackground } from '../composables/useBackground.js'
import { createSessionLayoutTracker } from '../utils/browserLayoutSync.js'

const LIVE_SYNC_IDLE_PAUSE_MS = 45_000 // Pause 60fps stream after 45s of no user interaction
const TARGET_STREAM_FPS = 60

const apiBase = inject('apiBase', '')
const {
  activeSlotKey,
  hasWallpaper,
  wallpaperUrl,
  wallpaperBlur,
  liveDesktopSync,
  desktopWindowSync,
  loadWallpaperBlob,
  applyBackgroundVars,
  setLiveSyncState,
  applyLiveStreamFrameMeta,
  setInferredWindowLayout,
} = useBackground()

const winPos = ref({ x: 0, y: 0, sw: 1920, sh: 1080 })
const sampleViewport = createSessionLayoutTracker()
let posTimer = null

function readWindowCoords() {
  if (typeof window === 'undefined' || typeof screen === 'undefined') return
  const res = sampleViewport(window)
  if (res.layoutChanged) {
    setInferredWindowLayout({
      layout: res.layout,
      chromeLeft: res.chromeLeft,
      chromeTop: res.chromeTop,
      dwmBorder: res.dwmBorder,
      browser: res.browser,
    })
  }
  if (res.x !== winPos.value.x || res.y !== winPos.value.y || res.sw !== winPos.value.sw || res.sh !== winPos.value.sh) {
    winPos.value = { x: res.x, y: res.y, sw: res.sw, sh: res.sh }
  }
}

function syncPolling() {
  if (posTimer) {
    clearInterval(posTimer)
    posTimer = null
  }
  if (!desktopWindowSync.value || !hasWallpaper.value || typeof document === 'undefined' || document.hidden) return
  readWindowCoords()
  posTimer = setInterval(readWindowCoords, 180)
}

const desktopSyncStyle = computed(() => {
  if (!desktopWindowSync.value) return undefined
  const { x, y, sw, sh } = winPos.value
  return {
    width: `${sw}px`,
    height: `${sh}px`,
    transform: `translate3d(${Math.round(-x)}px, ${Math.round(-y)}px, 0)`,
  }
})

// ---------- 30–60 FPS WebSocket live desktop wallpaper stream ----------
const liveCanvasRef = ref(null)
const liveCanvasReady = ref(false)
const isBlurredStream = computed(() => wallpaperBlur.value >= 4)

let liveWs = null
let reconnectTimer = null
let reconnectDelayMs = 800
let streamSessionId = 0
let lastStreamSource = 'desktop'
let lastFrameBlob = null

let pendingBitmap = null
let paintRafId = 0
let fpsFrameCount = 0
let fpsWindowStart = 0

let lastActivityAt = Date.now()
let lastActivityThrottleAt = 0
let isUserIdle = false
let idleCheckTimer = null

function clearPendingBitmap() {
  if (pendingBitmap) {
    try { pendingBitmap.close() } catch { /* ignore */ }
    pendingBitmap = null
  }
  if (paintRafId && typeof window !== 'undefined') {
    window.cancelAnimationFrame(paintRafId)
    paintRafId = 0
  }
}

function paintLatestBitmap() {
  paintRafId = 0
  const bitmap = pendingBitmap
  pendingBitmap = null
  if (!bitmap) return

  try {
    const canvas = liveCanvasRef.value
    if (canvas) {
      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
        canvas.width = bitmap.width
        canvas.height = bitmap.height
      }
      const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true })
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0)
        liveCanvasReady.value = true
      }
    }

    const now = performance.now()
    fpsFrameCount += 1
    if (!fpsWindowStart) fpsWindowStart = now
    const span = now - fpsWindowStart
    if (span >= 1000) {
      const measuredFps = Math.round((fpsFrameCount * 1000) / span)
      fpsFrameCount = 0
      fpsWindowStart = now
      setLiveSyncState({
        status: lastStreamSource === 'workerw-live' ? 'streaming' : 'static',
        fps: lastStreamSource === 'workerw-live' ? measuredFps : 0,
      })
    }
  } finally {
    try { bitmap.close() } catch { /* ignore */ }
  }
}

function buildStreamWsUrl() {
  const maxEdge = isBlurredStream.value ? 960 : 1280
  const quality = isBlurredStream.value ? 70 : 76
  const query = `maxEdge=${maxEdge}&quality=${quality}&fps=${TARGET_STREAM_FPS}`

  if (apiBase && /^https?:\/\//i.test(apiBase)) {
    const wsBase = apiBase.replace(/^http/i, 'ws').replace(/\/+$/, '')
    return `${wsBase}/api/wallpaper/desktop/ws?${query}`
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/api/wallpaper/desktop/ws?${query}`
}

function closeLiveStream(reasonStatus = 'off', persistLastFrame = false) {
  streamSessionId += 1
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
  if (liveWs) {
    const ws = liveWs
    liveWs = null
    ws.onopen = null
    ws.onmessage = null
    ws.onerror = null
    ws.onclose = null
    try {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, 'paused')
      }
    } catch { /* ignore */ }
  }
  clearPendingBitmap()
  fpsFrameCount = 0
  fpsWindowStart = 0

  if (persistLastFrame && lastFrameBlob) {
    applyLiveStreamFrameMeta(lastFrameBlob, lastStreamSource, activeSlotKey.value, true)
  }

  setLiveSyncState({ status: reasonStatus, fps: 0 })
}

function shouldStreamLive() {
  return Boolean(
    liveDesktopSync.value
    && hasWallpaper.value
    && typeof window !== 'undefined'
    && typeof WebSocket !== 'undefined'
    && typeof document !== 'undefined'
    && !document.hidden
    && !isUserIdle
  )
}

function syncLiveStreamConnection() {
  if (!liveDesktopSync.value || !hasWallpaper.value) {
    liveCanvasReady.value = false
    lastFrameBlob = null
    closeLiveStream('off')
    return
  }
  if (typeof document !== 'undefined' && document.hidden) {
    closeLiveStream('paused-hidden', true)
    return
  }
  if (isUserIdle) {
    closeLiveStream('paused-idle', true)
    return
  }
  if (liveWs && (liveWs.readyState === WebSocket.OPEN || liveWs.readyState === WebSocket.CONNECTING)) {
    return
  }

  connectLiveStream()
}

function connectLiveStream() {
  if (!shouldStreamLive()) return
  closeLiveStream('connecting')

  const sessionId = streamSessionId
  const slotSnapshotKey = activeSlotKey.value
  let ws
  try {
    ws = new WebSocket(buildStreamWsUrl())
    ws.binaryType = 'blob'
  } catch {
    setLiveSyncState({ status: 'off', fps: 0 })
    return
  }

  liveWs = ws

  ws.onopen = () => {
    if (sessionId !== streamSessionId) {
      try { ws.close() } catch { /* ignore */ }
      return
    }
    reconnectDelayMs = 800
    fpsFrameCount = 0
    fpsWindowStart = performance.now()
  }

  ws.onmessage = (event) => {
    if (sessionId !== streamSessionId || !shouldStreamLive()) return

    if (typeof event.data === 'string') {
      try {
        const msg = JSON.parse(event.data)
        if (msg?.type === 'meta' && msg.source) {
          lastStreamSource = msg.source
          setLiveSyncState({
            status: msg.source === 'workerw-live' ? 'streaming' : 'static',
            fps: msg.source === 'workerw-live' ? undefined : 0,
          })
        }
      } catch { /* ignore malformed meta */ }
      return
    }

    const blob = event.data instanceof Blob
      ? event.data
      : new Blob([event.data], { type: 'image/jpeg' })

    lastFrameBlob = blob
    applyLiveStreamFrameMeta(blob, lastStreamSource, slotSnapshotKey, false)

    const sendNextAck = () => {
      if (sessionId === streamSessionId && ws.readyState === WebSocket.OPEN) {
        try { ws.send('n') } catch { /* ignore */ }
      }
    }

    if (typeof createImageBitmap === 'function') {
      createImageBitmap(blob).then((bitmap) => {
        if (sessionId !== streamSessionId) {
          try { bitmap.close() } catch { /* ignore */ }
          return
        }
        if (pendingBitmap) {
          try { pendingBitmap.close() } catch { /* ignore */ }
        }
        pendingBitmap = bitmap
        // Pipeline overlap: send ACK right after decode completes (never flooding
        // the decoder, while letting the server capture the next frame in parallel
        // with vsync paint so display refresh stays locked at 60 FPS).
        sendNextAck()
        if (!paintRafId) {
          paintRafId = window.requestAnimationFrame(paintLatestBitmap)
        }
      }).catch(() => {
        sendNextAck()
      })
    } else {
      sendNextAck()
    }
  }

  ws.onerror = () => {
    // onclose handles clean backoff retry
  }

  ws.onclose = () => {
    if (liveWs === ws) liveWs = null
    if (sessionId !== streamSessionId) return
    if (!shouldStreamLive()) return

    setLiveSyncState({ status: 'connecting', fps: 0 })
    const delay = reconnectDelayMs
    reconnectDelayMs = Math.min(4000, Math.round(reconnectDelayMs * 1.6))
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (sessionId === streamSessionId && shouldStreamLive()) {
        connectLiveStream()
      }
    }, delay)
  }
}

// ---------- User activity / idle auto-pause ----------
function markUserActive() {
  const now = Date.now()
  if (now - lastActivityThrottleAt < 250 && !isUserIdle) return
  lastActivityThrottleAt = now
  lastActivityAt = now

  if (isUserIdle) {
    isUserIdle = false
    syncLiveStreamConnection()
  }
}

function checkIdlePause() {
  if (!liveDesktopSync.value || !hasWallpaper.value) return
  if (typeof document !== 'undefined' && document.hidden) return
  if (!isUserIdle && Date.now() - lastActivityAt >= LIVE_SYNC_IDLE_PAUSE_MS) {
    isUserIdle = true
    syncLiveStreamConnection()
  }
}

function updateIdleMonitor() {
  if (idleCheckTimer) {
    clearInterval(idleCheckTimer)
    idleCheckTimer = null
  }
  if (!liveDesktopSync.value || !hasWallpaper.value) {
    isUserIdle = false
    return
  }
  lastActivityAt = Date.now()
  isUserIdle = false
  idleCheckTimer = setInterval(checkIdlePause, 3000)
}

watch([desktopWindowSync, hasWallpaper], syncPolling)

watch([liveDesktopSync, hasWallpaper], () => {
  updateIdleMonitor()
  syncLiveStreamConnection()
})

watch(activeSlotKey, () => {
  liveCanvasReady.value = false
  lastFrameBlob = null
  if (liveDesktopSync.value && hasWallpaper.value) {
    closeLiveStream('connecting')
    syncLiveStreamConnection()
  } else {
    closeLiveStream('off')
  }
})

watch(isBlurredStream, () => {
  if (liveWs && shouldStreamLive()) {
    // Reconnect at updated sharp/blurred target resolution
    connectLiveStream()
  }
})

function handleVisibility() {
  syncPolling()
  if (!document.hidden) {
    lastActivityAt = Date.now()
    isUserIdle = false
  }
  syncLiveStreamConnection()
}

const ACTIVITY_EVENTS = ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchstart', 'scroll']

onMounted(() => {
  applyBackgroundVars()
  loadWallpaperBlob()
  syncPolling()
  updateIdleMonitor()
  syncLiveStreamConnection()
  window.addEventListener('resize', readWindowCoords)
  document.addEventListener('visibilitychange', handleVisibility)
  for (const evt of ACTIVITY_EVENTS) {
    window.addEventListener(evt, markUserActive, { passive: true, capture: true })
  }
})

onBeforeUnmount(() => {
  if (posTimer) clearInterval(posTimer)
  if (idleCheckTimer) clearInterval(idleCheckTimer)
  closeLiveStream('off', true)
  window.removeEventListener('resize', readWindowCoords)
  document.removeEventListener('visibilitychange', handleVisibility)
  for (const evt of ACTIVITY_EVENTS) {
    window.removeEventListener(evt, markUserActive, { capture: true })
  }
})
</script>

<style scoped>
.app-wallpaper-backdrop {
  position: fixed;
  inset: 0;
  z-index: -2;
  pointer-events: none;
  overflow: hidden;
  contain: strict;
  background-color: var(--surface-ground);
  transition: background-color 220ms cubic-bezier(0.2, 0, 0, 1);
}

.wallpaper-image-layer,
.ambient-backdrop-layer {
  position: absolute;
  inset: 0;
}

.wallpaper-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  transform: scale(1.06);
  filter: blur(var(--wallpaper-blur, 6px));
  will-change: transform, filter;
  display: block;
}

.wallpaper-live-canvas {
  position: absolute;
  inset: 0;
}

.wallpaper-img.desktop-synced {
  position: absolute;
  top: 0;
  left: 0;
  max-width: none;
  max-height: none;
  transition: transform 140ms linear;
}

.wallpaper-scrim {
  position: absolute;
  inset: 0;
  background: #000000;
  opacity: var(--wallpaper-dim, 0.18);
}
</style>
