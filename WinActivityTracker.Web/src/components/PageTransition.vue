<!--
  Preloaded Page Transition Host.
  1. Keeps top-level pages (/, /history, /settings) warm after idle preloading
     so switching tabs is instantaneous with zero blank/loading flash.
  2. Supports simultaneous cross-slide / Fluent slide / Material Design 3
     Shared-Axis transitions, plus GPU-smooth Geometric shape reveal where the
     inner clip-path mask expands IN LOCKSTEP with the bursting/fading shape.
-->
<template>
  <div ref="hostRef" class="page-stage" :data-motion-style="motionStyle">
    <div
      v-for="slot in mountedSlots"
      :key="slot.path"
      class="page-slot"
      :class="slotClass(slot.path)"
      :style="slotStyle(slot.path)"
      :aria-hidden="slot.path !== activePath ? 'true' : undefined"
      :inert="slot.path !== activePath || undefined"
    >
      <PageSlotWrapper :component="slot.component" :active="slot.path === activePath" />
    </div>
  </div>

  <div
    v-if="geometryVisible"
    :key="geometryKey"
    class="geometry-overlay"
    :class="{ finishing: geometryFinishing, burst: geometryExitVariant === 'burst' }"
    :style="geometryStyle"
    :data-exit-variant="geometryExitVariant"
    aria-hidden="true"
  >
    <svg class="geometry-shape" viewBox="0 0 100 100" role="presentation">
      <defs>
        <mask :id="maskId" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
          <rect width="100" height="100" fill="white" />
          <polygon :points="shapePoints.core" fill="black" />
        </mask>
      </defs>
      <polygon class="shape-edge" :points="shapePoints.edge" :mask="`url(#${maskId})`" />
    </svg>
  </div>
</template>

<script setup>
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import PageSlotWrapper from './PageSlotWrapper.js'

const props = defineProps({
  component: { type: [Object, Function], required: true },
  routeKey: { type: String, required: true },
  pageTransition: { type: String, default: 'slide' },
  // Map of route path -> dynamic loader () => import('...') for background preloading
  preloaders: { type: Object, default: () => ({}) },
  // 'classic' | 'fluent' | 'md3'
  motionStyle: { type: String, default: 'classic' },
})

const ROUTE_ORDER = ['/', '/history', '/settings']
const maskId = `geo-cutout-${useId()}`

const hostRef = ref(null)
const mountedSlots = shallowRef([{ path: props.routeKey, component: markRaw(props.component) }])
const activePath = ref(props.routeKey)
const leavingPath = ref('')
const enteringPath = ref('')
const slideDirection = ref('forward') // 'forward' | 'backward'

// Geometric transition state
const geometryVisible = ref(false)
const geometryFinishing = ref(false)
const geometryKey = ref(0)
const geometryDirection = ref({ x: '0vw', y: '-145vh' })
const geometryShape = ref('triangle')
const geometryRotation = ref(17)
const geometryExitVariant = ref('burst')
const geoTargetPath = ref('')
const geoRevealing = ref(false)
const geoClips = ref({
  arrive: 'polygon(50% 50%, 50% 50%, 50% 50%)',
  contract: 'polygon(50% 50%, 50% 50%, 50% 50%)',
  burst: 'polygon(-50% -50%, 150% -50%, 50% 180%)',
  full: 'polygon(-50% -50%, 150% -50%, 50% 180%)',
})
const stageScrollOffset = ref(0)

let transitionRevision = 0
let transitionStartedAt = 0
let slideTimer = null
let arriveTimer = null
let finishTimer = null
let readyTimer = null
let idlePreloadTimer = null
const loadingPaths = new Set()

const POINTS = {
  triangle: {
    edge: '50,3 98,91 2,91',
    core: '50,15 87,83 13,83',
    vertices: [[50, 15], [87, 83], [13, 83]],
  },
  star: {
    edge: '50,2 61,36 97,36 68,57 79,92 50,71 21,92 32,57 3,36 39,36',
    core: '50,14 58,42 86,42 63,59 72,82 50,67 28,82 37,59 14,42 42,42',
    vertices: [
      [50, 14], [58, 42], [86, 42], [63, 59], [72, 82],
      [50, 67], [28, 82], [37, 59], [14, 42], [42, 42],
    ],
  },
}

const shapePoints = computed(() => POINTS[geometryShape.value])
const burstScaleNum = computed(() => {
  if (typeof window === 'undefined') return 5
  return Math.hypot(window.innerWidth, window.innerHeight)
    / (Math.min(window.innerWidth, window.innerHeight) * 0.4714) * 1.9
})

const geometryStyle = computed(() => ({
  '--from-x': geometryDirection.value.x,
  '--from-y': geometryDirection.value.y,
  '--shape-rotation': `${geometryRotation.value}deg`,
  '--burst-scale': burstScaleNum.value.toFixed(2),
}))

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

function hasSlot(path) {
  return mountedSlots.value.some(s => s.path === path)
}

function upsertSlot(path, comp) {
  if (!path || !comp) return
  const raw = markRaw(comp)
  const existing = mountedSlots.value.find(s => s.path === path)
  if (existing) {
    if (existing.component !== raw) {
      mountedSlots.value = mountedSlots.value.map(s => s.path === path ? { path, component: raw } : s)
    }
    return
  }
  mountedSlots.value = [...mountedSlots.value, { path, component: raw }]
}

// Preload a route chunk AND mount it silently in a background slot so switching
// to it is instantaneous and already rendered.
async function preloadRoute(path) {
  if (!path || hasSlot(path) || loadingPaths.has(path)) return
  const loader = props.preloaders?.[path]
  if (typeof loader !== 'function') return
  loadingPaths.add(path)
  try {
    const mod = await loader()
    const comp = mod?.default || mod
    if (comp) upsertSlot(path, comp)
  } catch {
    // Non-fatal; router will load on demand if navigation occurs.
  } finally {
    loadingPaths.delete(path)
  }
}

function scheduleBackgroundPreload() {
  clearTimeout(idlePreloadTimer)
  if (typeof window === 'undefined' || !props.preloaders) return
  const remaining = ROUTE_ORDER.filter(p => p !== activePath.value && !hasSlot(p) && typeof props.preloaders[p] === 'function')
  if (!remaining.length) return

  const runNext = async () => {
    if (typeof document !== 'undefined' && document.hidden) return
    const nextPath = remaining.shift()
    if (!nextPath) return
    await preloadRoute(nextPath)
    if (remaining.length) {
      idlePreloadTimer = setTimeout(runNext, 450)
    }
  }

  // Wait until the initial page settles so preloading never competes with first paint.
  idlePreloadTimer = setTimeout(() => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => { void runNext() }, { timeout: 1500 })
    } else {
      void runNext()
    }
  }, 650)
}

function clearAllTimers() {
  clearTimeout(slideTimer)
  clearTimeout(arriveTimer)
  clearTimeout(finishTimer)
  clearTimeout(readyTimer)
  slideTimer = null
  arriveTimer = null
  finishTimer = null
  readyTimer = null
}

function resetScroll() {
  if (typeof window === 'undefined') return
  if (window.scrollY > 0) {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }
}

function randomRotation(shape) {
  const symmetry = shape === 'star' ? 72 : 120
  let degrees
  do {
    degrees = Math.random() * 360
    const remainder = degrees % symmetry
    if (Math.min(remainder, symmetry - remainder) > 10) break
  } while (true)
  return Number(degrees.toFixed(2))
}

function buildPolygonClip(shape, rotationDeg, scaleMultiplier, scrollY) {
  const host = hostRef.value?.getBoundingClientRect()
  const centerX = window.innerWidth / 2 - (host?.left || 0)
  const centerY = window.innerHeight / 2 - (host?.top || 0) - scrollY
  const baseSize = Math.min(window.innerWidth, window.innerHeight) * 0.4714 * scaleMultiplier
  const radians = rotationDeg * Math.PI / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return `polygon(${POINTS[shape].vertices.map(([x, y]) => {
    const lx = (x - 50) / 100 * baseSize
    const ly = (y - 50) / 100 * baseSize
    const px = centerX + lx * cos - ly * sin
    const py = centerY + lx * sin + ly * cos
    return `${px.toFixed(1)}px ${py.toFixed(1)}px`
  }).join(', ')})`
}

function computeGeoClips(shape, rotationDeg, scrollY) {
  const fullScale = burstScaleNum.value * 1.15
  return {
    arrive: buildPolygonClip(shape, rotationDeg, 1.18, scrollY),
    contract: buildPolygonClip(shape, rotationDeg, 0.80, scrollY),
    burst: buildPolygonClip(shape, rotationDeg, fullScale, scrollY),
    full: buildPolygonClip(shape, rotationDeg, fullScale, scrollY),
  }
}

function startSlideTransition(fromPath, toPath) {
  clearAllTimers()
  geometryVisible.value = false
  geometryFinishing.value = false
  geoRevealing.value = false
  geoTargetPath.value = ''

  const fromIdx = ROUTE_ORDER.indexOf(fromPath)
  const toIdx = ROUTE_ORDER.indexOf(toPath)
  slideDirection.value = (fromIdx !== -1 && toIdx !== -1 && toIdx < fromIdx) ? 'backward' : 'forward'

  if (prefersReducedMotion()) {
    leavingPath.value = ''
    enteringPath.value = ''
    activePath.value = toPath
    resetScroll()
    return
  }

  const rev = ++transitionRevision
  leavingPath.value = fromPath
  enteringPath.value = toPath
  activePath.value = toPath
  resetScroll()

  const duration = props.motionStyle === 'md3' ? 480 : props.motionStyle === 'fluent' ? 440 : 460
  slideTimer = setTimeout(() => {
    if (rev !== transitionRevision) return
    leavingPath.value = ''
    enteringPath.value = ''
  }, duration + 30)
}

function startGeometricTransition(toPath) {
  clearAllTimers()
  leavingPath.value = ''
  enteringPath.value = ''

  if (prefersReducedMotion()) {
    activePath.value = toPath
    geometryVisible.value = false
    geoRevealing.value = false
    geoTargetPath.value = ''
    resetScroll()
    return
  }

  const rev = ++transitionRevision
  transitionStartedAt = performance.now()
  stageScrollOffset.value = window.scrollY
  geometryShape.value = Math.random() < 0.5 ? 'triangle' : 'star'
  geometryExitVariant.value = Math.random() < 0.7 ? 'burst' : 'fade'
  const dir = Math.random() * Math.PI * 2
  geometryDirection.value = {
    x: `${(Math.cos(dir) * 140).toFixed(1)}vw`,
    y: `${(Math.sin(dir) * 140).toFixed(1)}vh`,
  }
  geometryRotation.value = randomRotation(geometryShape.value)
  geoClips.value = computeGeoClips(geometryShape.value, geometryRotation.value, stageScrollOffset.value)
  geometryKey.value += 1
  geometryFinishing.value = false
  geoRevealing.value = false
  geoTargetPath.value = toPath
  geometryVisible.value = true

  nextTick(() => awaitGeoReady(rev, toPath))
}

function awaitGeoReady(rev, toPath) {
  if (rev !== transitionRevision) return
  const slotEls = hostRef.value?.querySelectorAll('.page-slot')
  const idx = mountedSlots.value.findIndex(s => s.path === toPath)
  const targetEl = idx >= 0 ? slotEls?.[idx] : null
  const signal = targetEl?.querySelector('[data-page-ready]')
  const ready = !signal || signal.getAttribute('data-page-ready') === 'true'
  if (!ready && performance.now() - transitionStartedAt < 2500) {
    readyTimer = setTimeout(() => awaitGeoReady(rev, toPath), 40)
    return
  }

  const elapsed = performance.now() - transitionStartedAt
  const remaining = Math.max(0, 440 - elapsed)
  arriveTimer = setTimeout(() => finishGeometric(rev, toPath), remaining)
}

function finishGeometric(rev, toPath) {
  if (rev !== transitionRevision) return
  geoClips.value = computeGeoClips(geometryShape.value, geometryRotation.value, stageScrollOffset.value)
  geoRevealing.value = true
  geometryFinishing.value = true

  const exitMs = geometryExitVariant.value === 'burst' ? 440 : 380
  finishTimer = setTimeout(() => {
    if (rev !== transitionRevision) return
    activePath.value = toPath
    geoRevealing.value = false
    geoTargetPath.value = ''
    geometryVisible.value = false
    geometryFinishing.value = false
    resetScroll()
  }, exitMs)
}

function slotClass(path) {
  const isGeoTarget = geoTargetPath.value === path
  if (isGeoTarget) {
    return [
      'is-geo-target',
      {
        'is-geo-revealing': geoRevealing.value,
        'geo-burst': geoRevealing.value && geometryExitVariant.value === 'burst',
        'geo-fade': geoRevealing.value && geometryExitVariant.value === 'fade',
      },
    ]
  }
  if (path === leavingPath.value) {
    return ['is-leaving', `dir-${slideDirection.value}`]
  }
  if (path === enteringPath.value) {
    return ['is-entering', `dir-${slideDirection.value}`]
  }
  if (path === activePath.value) {
    return ['is-active']
  }
  return ['is-preloaded']
}

function slotStyle(path) {
  if (geoTargetPath.value !== path) return undefined
  return {
    '--stage-scroll': `${stageScrollOffset.value}px`,
    '--clip-arrive': geoClips.value.arrive,
    '--clip-contract': geoClips.value.contract,
    '--clip-burst': geoClips.value.burst,
    '--clip-full': geoClips.value.full,
  }
}

watch(
  [() => props.routeKey, () => props.component],
  ([nextPath, nextComp]) => {
    if (!nextPath || !nextComp) return
    upsertSlot(nextPath, nextComp)
    if (nextPath === activePath.value && !geoTargetPath.value) return
    if (nextPath === geoTargetPath.value) return

    const prevPath = activePath.value
    if (props.pageTransition === 'geometric') {
      startGeometricTransition(nextPath)
    } else {
      startSlideTransition(prevPath, nextPath)
    }
  }
)

watch(() => props.pageTransition, (val) => {
  if (val !== 'geometric' && geometryVisible.value) {
    transitionRevision += 1
    clearAllTimers()
    if (geoTargetPath.value) activePath.value = geoTargetPath.value
    geoTargetPath.value = ''
    geoRevealing.value = false
    geometryVisible.value = false
    geometryFinishing.value = false
  }
})

onMounted(() => {
  scheduleBackgroundPreload()
})

onBeforeUnmount(() => {
  clearAllTimers()
  clearTimeout(idlePreloadTimer)
})

defineExpose({ preloadRoute })
</script>

<style scoped>
.page-stage {
  position: relative;
  width: 100%;
  min-height: 400px;
}

.page-slot {
  width: 100%;
}

.page-slot.is-active {
  position: relative;
  z-index: 2;
  visibility: visible;
  opacity: 1;
}

/* Preloaded inactive pages stay mounted at full width so ECharts/layouts stay ready */
.page-slot.is-preloaded {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 0;
  overflow: hidden;
  visibility: hidden;
  opacity: 0;
  pointer-events: none;
  z-index: 0;
  contain: layout style;
}

/* Simultaneous full-stage horizontal carousel slide.
   Crucially keeps opacity: 1 and avoids will-change: opacity so Chromium never
   creates a Backdrop Root on .page-slot (preventing Acrylic cards from flashing
   transparent/unblurred during page transitions). */
.page-slot.is-leaving {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  z-index: 1;
  opacity: 1;
  pointer-events: none;
}

.page-slot.is-entering {
  position: relative;
  z-index: 3;
  opacity: 1;
}

/* Classic Memphis bold horizontal slide */
.page-stage[data-motion-style='classic'] .is-entering.dir-forward {
  animation: page-slide-enter-fwd 460ms cubic-bezier(0.22, 0.78, 0.18, 1) both;
}
.page-stage[data-motion-style='classic'] .is-leaving.dir-forward {
  animation: page-slide-leave-fwd 460ms cubic-bezier(0.22, 0.78, 0.18, 1) both;
}
.page-stage[data-motion-style='classic'] .is-entering.dir-backward {
  animation: page-slide-enter-bwd 460ms cubic-bezier(0.22, 0.78, 0.18, 1) both;
}
.page-stage[data-motion-style='classic'] .is-leaving.dir-backward {
  animation: page-slide-leave-bwd 460ms cubic-bezier(0.22, 0.78, 0.18, 1) both;
}

/* Fluent 2 smooth horizontal navigation slide */
.page-stage[data-motion-style='fluent'] .is-entering.dir-forward {
  animation: page-slide-enter-fwd 440ms cubic-bezier(0.18, 0.86, 0.22, 1) both;
}
.page-stage[data-motion-style='fluent'] .is-leaving.dir-forward {
  animation: page-slide-leave-fwd 440ms cubic-bezier(0.18, 0.86, 0.22, 1) both;
}
.page-stage[data-motion-style='fluent'] .is-entering.dir-backward {
  animation: page-slide-enter-bwd 440ms cubic-bezier(0.18, 0.86, 0.22, 1) both;
}
.page-stage[data-motion-style='fluent'] .is-leaving.dir-backward {
  animation: page-slide-leave-bwd 440ms cubic-bezier(0.18, 0.86, 0.22, 1) both;
}

/* Material Design 3 Shared-Axis X horizontal slide (Emphasized Decelerate) */
.page-stage[data-motion-style='md3'] .is-entering.dir-forward {
  animation: page-slide-enter-fwd 480ms cubic-bezier(0.18, 0.88, 0.22, 1) both;
}
.page-stage[data-motion-style='md3'] .is-leaving.dir-forward {
  animation: page-slide-leave-fwd 480ms cubic-bezier(0.18, 0.88, 0.22, 1) both;
}
.page-stage[data-motion-style='md3'] .is-entering.dir-backward {
  animation: page-slide-enter-bwd 480ms cubic-bezier(0.18, 0.88, 0.22, 1) both;
}
.page-stage[data-motion-style='md3'] .is-leaving.dir-backward {
  animation: page-slide-leave-bwd 480ms cubic-bezier(0.18, 0.88, 0.22, 1) both;
}

/* Full viewport-edge-to-edge slide distance: 50% + 50vw moves any centered
   container cleanly past the screen edge without overlapping the adjacent slot. */
@keyframes page-slide-enter-fwd {
  from { transform: translate3d(calc(50% + 50vw + 16px), 0, 0); }
  to { transform: translate3d(0, 0, 0); }
}
@keyframes page-slide-leave-fwd {
  from { transform: translate3d(0, 0, 0); }
  to { transform: translate3d(calc(-50% - 50vw - 16px), 0, 0); }
}
@keyframes page-slide-enter-bwd {
  from { transform: translate3d(calc(-50% - 50vw - 16px), 0, 0); }
  to { transform: translate3d(0, 0, 0); }
}
@keyframes page-slide-leave-bwd {
  from { transform: translate3d(0, 0, 0); }
  to { transform: translate3d(calc(50% + 50vw + 16px), 0, 0); }
}

/* Geometric shape reveal: clip-path animates IN LOCKSTEP with SVG burst/fade */
.page-slot.is-geo-target {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  visibility: hidden;
  pointer-events: none;
  z-index: 4;
  transform: translate3d(0, var(--stage-scroll, 0px), 0);
  contain: layout paint style;
}

.page-slot.is-geo-target.is-geo-revealing {
  visibility: visible;
  background: var(--surface-ground);
  will-change: clip-path;
}

:global(html[data-has-wallpaper='true']) .page-slot.is-geo-target.is-geo-revealing {
  background: transparent;
}

.page-slot.is-geo-target.geo-burst {
  animation: clip-burst-reveal 440ms cubic-bezier(0.58, 0.08, 0.92, 0.42) both;
}

.page-slot.is-geo-target.geo-fade {
  animation: clip-fade-reveal 380ms cubic-bezier(0.22, 0.72, 0.18, 1) both;
}

@keyframes clip-burst-reveal {
  0% { clip-path: var(--clip-arrive); }
  38% { clip-path: var(--clip-contract); }
  100% { clip-path: var(--clip-burst); }
}

@keyframes clip-fade-reveal {
  0% { clip-path: var(--clip-arrive); }
  100% { clip-path: var(--clip-full); }
}

.geometry-overlay {
  position: fixed;
  inset: 0;
  z-index: 2500;
  pointer-events: none;
  display: grid;
  place-items: center;
  overflow: hidden;
  contain: strict;
}

.geometry-shape {
  width: min(47.14vw, 47.14vh);
  height: min(47.14vw, 47.14vh);
  overflow: visible;
  transform-origin: center;
  will-change: transform, opacity;
  animation: geometry-arrive 440ms cubic-bezier(0.2, 0.78, 0.2, 1) both;
}

.shape-edge {
  fill: var(--primary-color);
}

.geometry-overlay.finishing .geometry-shape {
  animation: geometry-finish 380ms cubic-bezier(0.22, 0.72, 0.18, 1) both;
}

.geometry-overlay.finishing .shape-edge {
  animation: edge-finish 380ms ease both;
}

.geometry-overlay.finishing.burst .geometry-shape {
  animation: geometry-burst 440ms cubic-bezier(0.58, 0.08, 0.92, 0.42) both;
}

.geometry-overlay.finishing.burst .shape-edge {
  animation: edge-burst 440ms ease both;
}

@keyframes geometry-arrive {
  0% { transform: translate3d(var(--from-x), var(--from-y), 0) scale(0.42) rotate(calc(var(--shape-rotation) - 18deg)); }
  74% { transform: translate3d(0, 0, 0) scale(1) rotate(var(--shape-rotation)); }
  100% { transform: translate3d(0, 0, 0) scale(1.18) rotate(var(--shape-rotation)); }
}

@keyframes geometry-finish {
  from { transform: translate3d(0, 0, 0) scale(1.18) rotate(var(--shape-rotation)); opacity: 1; }
  40% { transform: translate3d(0, 0, 0) scale(1.26) rotate(var(--shape-rotation)); opacity: 0.9; }
  to { transform: translate3d(0, 0, 0) scale(1.38) rotate(var(--shape-rotation)); opacity: 0; }
}

@keyframes edge-finish {
  from { fill: var(--primary-color); }
  30%, 100% { fill: #ffffff; }
}

@keyframes geometry-burst {
  0% { transform: translate3d(0, 0, 0) scale(1.18) rotate(var(--shape-rotation)); opacity: 1; }
  38% { transform: translate3d(0, 0, 0) scale(0.80) rotate(var(--shape-rotation)); opacity: 1; }
  88% { opacity: 1; }
  100% { transform: translate3d(0, 0, 0) scale(var(--burst-scale)) rotate(var(--shape-rotation)); opacity: 0; }
}

@keyframes edge-burst {
  0%, 38% { fill: var(--primary-color); }
  55%, 100% { fill: #ffffff; }
}

@media (prefers-reduced-motion: reduce) {
  .geometry-overlay { display: none; }
  .page-slot.is-entering,
  .page-slot.is-leaving,
  .page-slot.is-geo-target { animation: none !important; }
}
</style>
