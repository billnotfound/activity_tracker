<template>
  <div class="date-calendar" @mousedown.stop>
    <div class="calendar-header">
      <button
        type="button"
        class="calendar-nav-btn"
        :disabled="!canGoPrevMonth"
        :aria-label="t('datePicker.prevMonth')"
        @click="stepMonth(-1)"
      >
        <ChevronLeft :size="16" aria-hidden="true" />
      </button>
      <span class="calendar-month-title">{{ monthTitle }}</span>
      <button
        type="button"
        class="calendar-nav-btn"
        :disabled="!canGoNextMonth"
        :aria-label="t('datePicker.nextMonth')"
        @click="stepMonth(1)"
      >
        <ChevronRight :size="16" aria-hidden="true" />
      </button>
    </div>

    <div class="calendar-weekdays" aria-hidden="true">
      <span v-for="day in weekdayLabels" :key="day" class="calendar-weekday">{{ day }}</span>
    </div>

    <div
      ref="scrollRef"
      class="calendar-scroll"
      role="region"
      :aria-label="monthTitle"
      @scroll.passive="onCalendarScroll"
    >
      <section
        v-for="month in monthBlocks"
        :key="month.key"
        class="calendar-month-section"
        :data-month-key="month.key"
      >
        <div class="calendar-month-label">{{ month.label }}</div>
        <div class="calendar-grid" role="grid" :aria-label="month.label">
          <button
            v-for="cell in month.cells"
            :key="cell.key"
            type="button"
            class="calendar-cell"
            :style="cell.gridColumnStart ? { gridColumnStart: cell.gridColumnStart } : undefined"
            :class="{
              'is-disabled': cell.disabled,
              'is-today': cell.isToday,
              'is-selected': cell.isSelected,
              'is-range-start': cell.isRangeStart,
              'is-range-end': cell.isRangeEnd,
              'is-in-range': cell.isInRange,
            }"
            :disabled="cell.disabled"
            :aria-label="cell.ariaLabel"
            :aria-pressed="cell.isSelected || cell.isRangeStart || cell.isRangeEnd"
            @click="!cell.disabled && emit('select', cell.date)"
          >
            {{ cell.day }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { useI18n } from '../../i18n/index.js'

const props = defineProps({
  rangeStart: { type: Date, default: null },
  rangeEnd: { type: Date, default: null },
  minDate: { type: Date, default: null },
  maxDate: { type: Date, default: null },
  focusDate: { type: Date, default: null },
})

const emit = defineEmits(['select'])
const { t, locale } = useI18n()

function startOfDayMs(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function monthIndex(year, month) {
  return year * 12 + month
}

function fromMonthIndex(idx) {
  const year = Math.floor(idx / 12)
  const month = ((idx % 12) + 12) % 12
  return { year, month }
}

function monthKey(year, month) {
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

function formatMonthLabel(year, month) {
  if (locale.value === 'zh-CN') {
    return `${year}年${month + 1}月`
  }
  return new Date(year, month, 1).toLocaleDateString('en-US', { year: 'numeric', month: 'short' })
}

const initialRef = props.focusDate || props.rangeEnd || props.rangeStart || new Date()
const viewYear = ref(initialRef.getFullYear())
const viewMonth = ref(initialRef.getMonth())
const scrollRef = ref(null)

const minDayMs = computed(() => startOfDayMs(props.minDate))
const maxDayMs = computed(() => startOfDayMs(props.maxDate))

const maxMonthIdx = computed(() => {
  const candidates = []
  const now = new Date()
  candidates.push(monthIndex(now.getFullYear(), now.getMonth()))
  if (maxDayMs.value !== null) {
    const d = new Date(maxDayMs.value)
    candidates.push(monthIndex(d.getFullYear(), d.getMonth()))
  }
  if (props.focusDate instanceof Date && !Number.isNaN(props.focusDate.getTime())) {
    candidates.push(monthIndex(props.focusDate.getFullYear(), props.focusDate.getMonth()))
  }
  return Math.max(...candidates)
})

// Earliest month to display: include at least 12 months back so the calendar is
// always smoothly scrollable, and extend further back if minDate or user scroll demands it.
const extraMonthsBack = ref(0)

const minAllowedMonthIdx = computed(() => {
  if (minDayMs.value === null) return null
  const d = new Date(minDayMs.value)
  return monthIndex(d.getFullYear(), d.getMonth())
})

const startMonthIdx = computed(() => {
  const defaultSpanStart = maxMonthIdx.value - 11 - extraMonthsBack.value
  const focusIdx = monthIndex(viewYear.value, viewMonth.value)
  let earliest = Math.min(defaultSpanStart, focusIdx - 2)
  if (minAllowedMonthIdx.value !== null) {
    // Include down to minAllowedMonthIdx (capped to 36 months initially, expandable via scroll)
    const minVisible = Math.max(minAllowedMonthIdx.value, maxMonthIdx.value - 35 - extraMonthsBack.value)
    earliest = Math.min(earliest, minVisible)
  }
  return earliest
})

const weekdayLabels = computed(() =>
  locale.value === 'zh-CN'
    ? ['日', '一', '二', '三', '四', '五', '六']
    : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
)

const monthTitle = computed(() => formatMonthLabel(viewYear.value, viewMonth.value))

const canGoPrevMonth = computed(() => {
  const currentIdx = monthIndex(viewYear.value, viewMonth.value)
  if (minAllowedMonthIdx.value !== null) {
    return currentIdx > Math.min(minAllowedMonthIdx.value, startMonthIdx.value)
  }
  return true
})

const canGoNextMonth = computed(() => {
  const currentIdx = monthIndex(viewYear.value, viewMonth.value)
  return currentIdx < maxMonthIdx.value
})

const monthBlocks = computed(() => {
  const todayMs = startOfDayMs(new Date())
  const sMs = startOfDayMs(props.rangeStart)
  const eMs = startOfDayMs(props.rangeEnd ?? props.rangeStart)
  const lowMs = sMs !== null && eMs !== null ? Math.min(sMs, eMs) : (sMs ?? eMs)
  const highMs = sMs !== null && eMs !== null ? Math.max(sMs, eMs) : (eMs ?? sMs)
  const isRange = lowMs !== null && highMs !== null && lowMs !== highMs

  const blocks = []
  for (let idx = startMonthIdx.value; idx <= maxMonthIdx.value; idx++) {
    const { year, month } = fromMonthIndex(idx)
    const firstOfMonth = new Date(year, month, 1)
    const leading = firstOfMonth.getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const cells = []

    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(year, month, day)
      const ms = date.getTime()
      const disabled = (minDayMs.value !== null && ms < minDayMs.value)
        || (maxDayMs.value !== null && ms > maxDayMs.value)
      const isRangeStart = isRange && ms === lowMs
      const isRangeEnd = isRange && ms === highMs
      const isInRange = isRange && ms > lowMs && ms < highMs
      const isSelected = !isRange && lowMs !== null && ms === lowMs

      const mm = String(month + 1).padStart(2, '0')
      const dd = String(day).padStart(2, '0')
      cells.push({
        key: `${year}-${mm}-${dd}`,
        date,
        day,
        gridColumnStart: day === 1 && leading > 0 ? leading + 1 : 0,
        disabled,
        isToday: ms === todayMs,
        isSelected,
        isRangeStart,
        isRangeEnd,
        isInRange,
        ariaLabel: `${year}/${mm}/${dd}`,
      })
    }

    blocks.push({
      idx,
      year,
      month,
      key: monthKey(year, month),
      label: formatMonthLabel(year, month),
      cells,
    })
  }
  return blocks
})

let scrollRaf = 0
let extendingEarlier = false
let programmaticLockUntil = 0

function sectionOffsetTop(container, el) {
  return el.offsetParent === container ? el.offsetTop : el.offsetTop - container.offsetTop
}

function scrollToMonth(year, month, behavior = 'instant') {
  const container = scrollRef.value
  if (!container) return
  const key = monthKey(year, month)
  const target = container.querySelector(`[data-month-key="${key}"]`)
  if (!target) return
  const top = sectionOffsetTop(container, target)
  if (behavior === 'smooth') {
    programmaticLockUntil = performance.now() + 420
  }
  container.scrollTo({ top: Math.max(0, top), behavior })
}

async function extendEarlierMonths() {
  const container = scrollRef.value
  if (!container || extendingEarlier) return
  if (minAllowedMonthIdx.value !== null && startMonthIdx.value <= minAllowedMonthIdx.value) return
  extendingEarlier = true
  const prevHeight = container.scrollHeight
  const prevTop = container.scrollTop
  extraMonthsBack.value += 12
  await nextTick()
  const delta = container.scrollHeight - prevHeight
  if (delta > 0) {
    container.scrollTop = prevTop + delta
  }
  extendingEarlier = false
}

function syncVisibleMonthFromScroll() {
  const container = scrollRef.value
  if (!container) return
  if (container.scrollTop < 48) {
    extendEarlierMonths()
  }
  if (performance.now() < programmaticLockUntil) return

  const sections = container.querySelectorAll('.calendar-month-section')
  if (!sections.length) return
  const viewTop = container.scrollTop
  const viewBottom = viewTop + container.clientHeight
  let activeSection = sections[0]
  let bestVisible = -1
  for (const section of sections) {
    const top = sectionOffsetTop(container, section)
    const bottom = top + section.offsetHeight
    const visible = Math.min(viewBottom, bottom) - Math.max(viewTop, top)
    if (visible > bestVisible) {
      bestVisible = visible
      activeSection = section
    }
  }
  const key = activeSection?.dataset?.monthKey
  if (!key) return
  const [y, m] = key.split('-').map(Number)
  if (Number.isFinite(y) && Number.isFinite(m) && (y !== viewYear.value || m - 1 !== viewMonth.value)) {
    viewYear.value = y
    viewMonth.value = m - 1
  }
}

function onCalendarScroll() {
  if (scrollRaf) return
  scrollRaf = window.requestAnimationFrame(() => {
    scrollRaf = 0
    syncVisibleMonthFromScroll()
  })
}

async function stepMonth(delta) {
  const targetIdx = monthIndex(viewYear.value, viewMonth.value) + delta
  if (targetIdx > maxMonthIdx.value) return
  if (targetIdx < startMonthIdx.value) {
    extraMonthsBack.value += Math.max(12, startMonthIdx.value - targetIdx + 2)
    await nextTick()
  }
  const { year, month } = fromMonthIndex(targetIdx)
  viewYear.value = year
  viewMonth.value = month
  await nextTick()
  scrollToMonth(year, month, 'smooth')
}

watch(() => props.focusDate?.getTime(), async (ms) => {
  if (!Number.isFinite(ms)) return
  const d = new Date(ms)
  const nextY = d.getFullYear()
  const nextM = d.getMonth()
  viewYear.value = nextY
  viewMonth.value = nextM
  await nextTick()
  scrollToMonth(nextY, nextM, 'smooth')
})

onMounted(async () => {
  await nextTick()
  scrollToMonth(viewYear.value, viewMonth.value, 'instant')
})

onUnmounted(() => {
  if (scrollRaf) window.cancelAnimationFrame(scrollRaf)
})
</script>

<style lang="scss" scoped>
.date-calendar {
  background: var(--surface-panel-bg);
  border: 1px solid color-mix(in oklab, var(--card-border-color) 75%, transparent);
  border-radius: var(--radius-md);
  padding: 12px 12px 10px;
  user-select: none;
  display: flex;
  flex-direction: column;
}

.calendar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  flex-shrink: 0;
}

.calendar-month-title {
  font-family: var(--ui-font-display);
  font-size: 0.94rem;
  font-weight: 600;
  color: var(--text-color);
  font-variant-numeric: tabular-nums;
}

.calendar-nav-btn {
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-color-secondary);
  cursor: pointer;
  display: grid;
  place-items: center;
  transition: background-color var(--motion-fast) var(--motion-standard), color var(--motion-fast) var(--motion-standard);

  &:hover:not(:disabled) {
    background: var(--state-hover);
    color: var(--text-color);
  }

  &:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  &:disabled {
    opacity: 0.28;
    cursor: not-allowed;
  }
}

.calendar-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  padding-inline-end: 6px;
  padding-bottom: 5px;
  border-bottom: 1px solid color-mix(in oklab, var(--card-border-color) 70%, transparent);
  margin-bottom: 6px;
  flex-shrink: 0;
}

.calendar-weekday {
  text-align: center;
  font-size: 0.76rem;
  font-weight: 500;
  color: var(--text-color-secondary);
  padding-block: 2px;
}

.calendar-scroll {
  position: relative;
  height: 238px;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-gutter: stable;
  padding-inline-end: 2px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.calendar-month-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex-shrink: 0;

  &:last-child {
    padding-bottom: 10px;
  }
}

.calendar-month-label {
  font-family: var(--ui-font-display);
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text-color-secondary);
  font-variant-numeric: tabular-nums;
  padding: 2px 4px 0;
}

.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 3px;
}

.calendar-cell {
  height: 32px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-color);
  font-family: var(--ui-font-sans);
  font-size: 0.84rem;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  display: grid;
  place-items: center;
  transition:
    background-color var(--motion-fast) var(--motion-standard),
    color var(--motion-fast) var(--motion-standard),
    border-color var(--motion-fast) var(--motion-standard),
    transform 100ms ease;

  &:hover:not(:disabled):not(.is-selected):not(.is-range-start):not(.is-range-end) {
    background: var(--state-hover);
  }

  &:active:not(:disabled) {
    transform: scale(0.95);
  }

  &:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 1px;
  }

  &.is-disabled {
    color: var(--text-color-secondary);
    opacity: 0.3;
    cursor: not-allowed;
  }

  &.is-today:not(.is-selected):not(.is-range-start):not(.is-range-end) {
    border-color: color-mix(in oklab, var(--primary-color) 52%, transparent);
    color: var(--primary-color);
    font-weight: 600;
  }

  &.is-in-range {
    background: var(--container-primary-bg);
    color: var(--on-primary-container);
    opacity: 1;
  }

  &.is-selected,
  &.is-range-start,
  &.is-range-end {
    background: var(--primary-color);
    color: var(--on-primary);
    font-weight: 600;
    opacity: 1;
  }
}
</style>
