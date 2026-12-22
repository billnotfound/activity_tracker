// Live-cursor circular ripple reveal for Light <-> Dark mode transitions.
// Passively tracks the live pointer position so after the independent 500ms
// delay the circle blooms strictly from radius 0px at the cursor's CURRENT
// position (never the stale click coordinate), and keeps its center locked to
// the live cursor via WAAPI `effect.setKeyframes()` if the mouse keeps moving.

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

const livePointer = {
  x: 0,
  y: 0,
  valid: false,
}

let pointerTrackingInitialized = false
let pointerMoveSubscriber = null

function recordPointerEvent(event) {
  if (!event) return
  if (typeof event.clientX === 'number' && typeof event.clientY === 'number'
      && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
    livePointer.x = event.clientX
    livePointer.y = event.clientY
    livePointer.valid = true
    if (pointerMoveSubscriber) {
      pointerMoveSubscriber(livePointer.x, livePointer.y)
    }
  }
}

export function initLivePointerTracking() {
  if (pointerTrackingInitialized || typeof window === 'undefined') return
  pointerTrackingInitialized = true
  window.addEventListener('pointermove', recordPointerEvent, { passive: true, capture: true })
  window.addEventListener('pointerdown', recordPointerEvent, { passive: true, capture: true })
  window.addEventListener('mousemove', recordPointerEvent, { passive: true, capture: true })
}

initLivePointerTracking()

export function getLivePointerOrigin() {
  if (!livePointer.valid || typeof window === 'undefined') return null
  return {
    x: Math.max(0, Math.min(window.innerWidth, livePointer.x)),
    y: Math.max(0, Math.min(window.innerHeight, livePointer.y)),
  }
}

export function extractRippleOrigin(input) {
  if (!input || typeof window === 'undefined') return null

  if (typeof input.x === 'number' && typeof input.y === 'number'
      && Number.isFinite(input.x) && Number.isFinite(input.y)) {
    return { x: input.x, y: input.y }
  }

  if (typeof input.clientX === 'number' && typeof input.clientY === 'number'
      && (input.clientX !== 0 || input.clientY !== 0)) {
    return { x: input.clientX, y: input.clientY }
  }

  const el = input.currentTarget instanceof Element
    ? input.currentTarget
    : input.target instanceof Element
      ? input.target
      : input instanceof Element
        ? input
        : null
  if (el) {
    const rect = el.getBoundingClientRect()
    if (rect.width > 0 || rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      }
    }
  }

  return null
}

function clampOrigin(origin) {
  const vw = window.innerWidth || 1
  const vh = window.innerHeight || 1
  return {
    x: Math.max(0, Math.min(vw, origin.x)),
    y: Math.max(0, Math.min(vh, origin.y)),
  }
}

function computeMaxRadius(x, y) {
  const vw = window.innerWidth || 1
  const vh = window.innerHeight || 1
  return Math.ceil(Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y)))
}

let activeTransition = null

export function runThemeRipple(fallbackOrigin, applyFn, durationMs = 460) {
  if (typeof applyFn !== 'function') return

  // Always prefer the live mouse position at the moment the transition starts.
  const currentOrigin = getLivePointerOrigin() || fallbackOrigin
  if (typeof document === 'undefined'
      || !currentOrigin
      || prefersReducedMotion()
      || typeof document.startViewTransition !== 'function') {
    applyFn()
    return
  }

  const root = document.documentElement
  const initialOrigin = clampOrigin(currentOrigin)

  pointerMoveSubscriber = null
  try {
    activeTransition?.skipTransition?.()
  } catch {
    // Ignore already-settled transition
  }

  root.dataset.themeRipple = '1'
  let vt
  try {
    vt = document.startViewTransition(() => applyFn())
    activeTransition = vt
  } catch {
    delete root.dataset.themeRipple
    applyFn()
    return
  }

  vt.ready.then(() => {
    if (activeTransition !== vt) return
    const buildKeyframes = (pos) => {
      const clamped = clampOrigin(pos)
      const maxR = computeMaxRadius(clamped.x, clamped.y)
      const cx = clamped.x.toFixed(1)
      const cy = clamped.y.toFixed(1)
      root.dataset.rippleCenter = `${cx},${cy}`
      return [
        { clipPath: `circle(0px at ${cx}px ${cy}px)` },
        { clipPath: `circle(${maxR}px at ${cx}px ${cy}px)` },
      ]
    }

    try {
      const startPos = getLivePointerOrigin() || initialOrigin
      // Ease-in-out curve ensures radius visibly starts at 0px at the cursor tip
      // and expands smoothly outward instead of jumping huge on frame 1.
      const anim = root.animate(buildKeyframes(startPos), {
        duration: durationMs,
        easing: 'cubic-bezier(0.45, 0, 0.2, 1)',
        fill: 'both',
        pseudoElement: '::view-transition-new(root)',
      })

      // Continuously re-center the expanding circle if the pointer keeps moving.
      pointerMoveSubscriber = (px, py) => {
        if (activeTransition !== vt || anim.playState !== 'running') return
        try {
          anim.effect?.setKeyframes(buildKeyframes({ x: px, y: py }))
        } catch {
          // Ignore if effect cannot update after finish
        }
      }
    } catch {
      // Fallback gracefully if pseudo-element animation is unsupported
    }
  }).catch(() => {})

  vt.finished.finally(() => {
    if (activeTransition === vt) {
      pointerMoveSubscriber = null
      activeTransition = null
      delete root.dataset.themeRipple
      delete root.dataset.rippleCenter
    }
  }).catch(() => {})
}
