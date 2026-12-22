import { ref, watch, onMounted, onBeforeUnmount, nextTick, getCurrentInstance } from 'vue'

// Compute untransformed layout offset of `el` relative to `host`.
// Unlike getBoundingClientRect(), offsetLeft/offsetTop are immune to CSS
// `transform: translate3d(...)` hover lifts so the outer frame never
// double-shifts or jitters while an item lifts up!
function measureRelativeBox(root, item) {
  let left = 0
  let top = 0
  let node = item
  while (node && node !== root && root.contains(node)) {
    left += node.offsetLeft
    top += node.offsetTop
    const parent = node.offsetParent
    if (!parent || parent === root) break
    if (!root.contains(parent)) {
      const a = root.getBoundingClientRect()
      const b = item.getBoundingClientRect()
      return {
        left: b.left - a.left - root.clientLeft + root.scrollLeft,
        top: b.top - a.top - root.clientTop + root.scrollTop,
        width: item.offsetWidth || b.width,
        height: item.offsetHeight || b.height,
      }
    }
    node = parent
  }
  return {
    left: left - root.clientLeft,
    top: top - root.clientTop,
    width: item.offsetWidth,
    height: item.offsetHeight,
  }
}

function findNearestItem(root, itemSelector, clientX, clientY, maxGap = 28) {
  const items = [...root.querySelectorAll(itemSelector)]
  if (!items.length) return null
  const hostRect = root.getBoundingClientRect()
  const relX = clientX - hostRect.left - root.clientLeft + root.scrollLeft
  const relY = clientY - hostRect.top - root.clientTop + root.scrollTop
  let best = null
  let bestDist = Infinity
  for (const el of items) {
    const box = measureRelativeBox(root, el)
    if (box.width <= 0 || box.height <= 0) continue
    const dx = relX < box.left ? box.left - relX : relX > box.left + box.width ? relX - (box.left + box.width) : 0
    const dy = relY < box.top ? box.top - relY : relY > box.top + box.height ? relY - (box.top + box.height) : 0
    const dist = Math.hypot(dx, dy)
    if (dist < bestDist) {
      bestDist = dist
      best = el
    }
  }
  return bestDist <= maxGap ? best : null
}

// Shared sliding & magnetic selection frame for navbars, tabs, and period buttons.
// Exposes:
// - `style`: single-frame mode (follows hover, settles back to active on leave)
// - `activeStyle`: always locked to the active element (ideal for Fluent/MD3 active bar)
// - `hoverStyle`: independent fluid hover pill (visible only while hovering inside host)
export function useSelectionFrame(host, itemSelector, activeSelector, options = {}) {
  const magnetX = Number.isFinite(options.magnetX) ? options.magnetX : 4.5
  const magnetY = Number.isFinite(options.magnetY) ? options.magnetY : 2.2
  const maxGap = Number.isFinite(options.maxGap) ? options.maxGap : 28
  const bindPointer = Boolean(options.bindPointer)

  const style = ref({ opacity: 0 })
  const activeStyle = ref({ opacity: 0 })
  const hoverStyle = ref({ opacity: 0 })
  const hovered = ref(false)
  const hoveredIsActive = ref(false)
  const magneticOffset = ref({ x: 0, y: 0 })

  let target = null
  let markedEl = null
  let initialized = false
  let activeInitialized = false
  let hoverInitialized = false
  let observer, mutations, frame, settleFrame

  function setHoveredMarker(el) {
    if (markedEl === el) return
    if (markedEl) {
      markedEl.removeAttribute('data-frame-hovered')
    }
    markedEl = el || null
    if (markedEl) {
      markedEl.setAttribute('data-frame-hovered', 'true')
    }
  }

  function writeHostMagnet(x, y) {
    magneticOffset.value = { x, y }
    if (host.value) {
      host.value.style.setProperty('--mag-x', `${x.toFixed(2)}px`)
      host.value.style.setProperty('--mag-y', `${y.toFixed(2)}px`)
    }
  }

  function applyBoxTo(targetRef, box, initFlag, extra = {}) {
    const next = {
      opacity: 1,
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      ...extra,
    }
    if (!initFlag) {
      targetRef.value = { ...next, transition: 'none' }
      settleFrame = requestAnimationFrame(() => {
        if (targetRef.value.transition === 'none') {
          const { transition: _, ...rest } = targetRef.value
          targetRef.value = rest
        }
      })
      return true
    }
    targetRef.value = next
    return true
  }

  function measure() {
    const root = host.value
    if (!root) return

    const activeItem = root.querySelector(activeSelector)
    hoveredIsActive.value = Boolean(hovered.value && target && activeItem && target === activeItem)
    if (activeItem) {
      const activeBox = measureRelativeBox(root, activeItem)
      if (activeBox.width > 0 && activeBox.height > 0) {
        activeInitialized = applyBoxTo(activeStyle, activeBox, activeInitialized)
      }
    }

    const followItem = target?.isConnected && root.contains(target) ? target : activeItem
    if (followItem) {
      const box = measureRelativeBox(root, followItem)
      if (box.width > 0 && box.height > 0) {
        initialized = applyBoxTo(style, box, initialized, {
          '--mag-x': `${magneticOffset.value.x.toFixed(2)}px`,
          '--mag-y': `${magneticOffset.value.y.toFixed(2)}px`,
        })
      }
    }

    if (hovered.value && target?.isConnected && root.contains(target)) {
      const hBox = measureRelativeBox(root, target)
      if (hBox.width > 0 && hBox.height > 0) {
        hoverInitialized = applyBoxTo(hoverStyle, hBox, hoverInitialized, {
          '--mag-x': `${magneticOffset.value.x.toFixed(2)}px`,
          '--mag-y': `${magneticOffset.value.y.toFixed(2)}px`,
        })
      }
    } else if (hoverStyle.value.opacity !== 0) {
      hoverStyle.value = { ...hoverStyle.value, opacity: 0 }
    }
  }

  function schedule() {
    if (typeof requestAnimationFrame === 'undefined') return
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(measure)
  }

  function select(element) {
    target = element || null
    hovered.value = Boolean(target)
    setHoveredMarker(target)
    if (!target) {
      writeHostMagnet(0, 0)
    }
    nextTick(measure)
  }

  function reset() {
    target = null
    hovered.value = false
    hoveredIsActive.value = false
    setHoveredMarker(null)
    writeHostMagnet(0, 0)
    hoverInitialized = false
    measure()
  }

  function syncActive() {
    nextTick(schedule)
  }

  function hover(event) {
    if (event.pointerType === 'touch') return
    const root = host.value
    if (!root) return
    let item = event.target?.closest?.(itemSelector)
    if (!item || !root.contains(item)) {
      // Bridge small gaps between sibling items, but release immediately if pointer leaves the strip.
      item = findNearestItem(root, itemSelector, event.clientX, event.clientY, maxGap)
    }
    if (!item || !root.contains(item)) {
      if (hovered.value || target) reset()
      return
    }

    target = item
    hovered.value = true
    setHoveredMarker(item)

    // Compute magnetic pull against the UNTRANSFORMED layout box so lifting
    // the hovered item never creates a getBoundingClientRect() jitter loop.
    const hostRect = root.getBoundingClientRect()
    const box = measureRelativeBox(root, item)
    if (box.width > 0 && box.height > 0) {
      const itemLeft = hostRect.left + root.clientLeft - root.scrollLeft + box.left
      const itemTop = hostRect.top + root.clientTop - root.scrollTop + box.top
      const nx = Math.max(-1, Math.min(1, ((event.clientX - itemLeft) / box.width - 0.5) * 2))
      const ny = Math.max(-1, Math.min(1, ((event.clientY - itemTop) / box.height - 0.5) * 2))
      writeHostMagnet(nx * magnetX, ny * magnetY)
    }
    // Update synchronously on the pointermove tick so frame & text stay 100% locked
    measure()
  }

  if (getCurrentInstance()) {
    let boundEl = null
    let stopHostWatch = null

    const attachHost = (el) => {
      if (boundEl && bindPointer) {
        boundEl.removeEventListener('pointermove', hover)
        boundEl.removeEventListener('pointerleave', reset)
      }
      observer?.disconnect()
      mutations?.disconnect()
      boundEl = el || null
      if (!boundEl) return

      const observe = () => {
        observer.disconnect()
        if (!boundEl) return
        observer.observe(boundEl)
        boundEl.querySelectorAll(itemSelector).forEach(e => observer.observe(e))
        schedule()
      }
      mutations = new MutationObserver(observe)
      mutations.observe(boundEl, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'aria-selected', 'aria-current'],
      })
      if (bindPointer) {
        boundEl.addEventListener('pointermove', hover)
        boundEl.addEventListener('pointerleave', reset)
      }
      observe()
    }

    onMounted(() => {
      observer = new ResizeObserver(schedule)
      stopHostWatch = watch(() => host.value, (el) => attachHost(el), { immediate: true })
      window.addEventListener('resize', schedule)
      document.fonts?.ready?.then(schedule).catch(() => {})
    })
    onBeforeUnmount(() => {
      stopHostWatch?.()
      if (boundEl && bindPointer) {
        boundEl.removeEventListener('pointermove', hover)
        boundEl.removeEventListener('pointerleave', reset)
      }
      boundEl = null
      setHoveredMarker(null)
      observer?.disconnect()
      mutations?.disconnect()
      cancelAnimationFrame(frame)
      cancelAnimationFrame(settleFrame)
      window.removeEventListener('resize', schedule)
    })
  }

  return { style, activeStyle, hoverStyle, hovered, hoveredIsActive, magneticOffset, select, reset, syncActive, hover }
}
