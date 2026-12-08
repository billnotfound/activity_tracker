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

    <div class="calendar-grid" role="grid" :aria-label="monthTitle">
      <button
        v-for="cell in cells"
        :key="cell.key"
        type="button"
        class="calendar-cell"
        :class="{
          'is-outside': !cell.inMonth,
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
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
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

const initialRef = props.focusDate || props.rangeEnd || props.rangeStart || new Date()
const viewYear = ref(initialRef.getFullYear())
const viewMonth = ref(initialRef.getMonth())

watch(() => props.focusDate?.getTime(), (ms) => {
  if (!Number.isFinite(ms)) return
  const d = new Date(ms)
  viewYear.value = d.getFullYear()
  viewMonth.value = d.getMonth()
})

const weekdayLabels = computed(() =>
  locale.value === 'zh-CN'
    ? ['日', '一', '二', '三', '四', '五', '六']
    : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
)

const monthTitle = computed(() => {
  if (locale.value === 'zh-CN') {
    return `${viewYear.value}年${viewMonth.value + 1}月`
  }
  const d = new Date(viewYear.value, viewMonth.value, 1)
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short' })
})

const minDayMs = computed(() => startOfDayMs(props.minDate))
const maxDayMs = computed(() => startOfDayMs(props.maxDate))

const canGoPrevMonth = computed(() => {
  if (minDayMs.value === null) return true
  const minD = new Date(minDayMs.value)
  return viewYear.value > minD.getFullYear()
    || (viewYear.value === minD.getFullYear() && viewMonth.value > minD.getMonth())
})

const canGoNextMonth = computed(() => {
  if (maxDayMs.value === null) return true
  const maxD = new Date(maxDayMs.value)
  return viewYear.value < maxD.getFullYear()
    || (viewYear.value === maxD.getFullYear() && viewMonth.value < maxD.getMonth())
})

function stepMonth(delta) {
  const next = new Date(viewYear.value, viewMonth.value + delta, 1)
  viewYear.value = next.getFullYear()
  viewMonth.value = next.getMonth()
}

const cells = computed(() => {
  const y = viewYear.value
  const m = viewMonth.value
  const firstOfMonth = new Date(y, m, 1)
  const leading = firstOfMonth.getDay()
  const gridStart = new Date(y, m, 1 - leading)
  const todayMs = startOfDayMs(new Date())

  const sMs = startOfDayMs(props.rangeStart)
  const eMs = startOfDayMs(props.rangeEnd ?? props.rangeStart)
  const lowMs = sMs !== null && eMs !== null ? Math.min(sMs, eMs) : (sMs ?? eMs)
  const highMs = sMs !== null && eMs !== null ? Math.max(sMs, eMs) : (eMs ?? sMs)
  const isRange = lowMs !== null && highMs !== null && lowMs !== highMs

  const result = []
  for (let i = 0; i < 42; i++) {
    const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i)
    const ms = date.getTime()
    const inMonth = date.getMonth() === m
    const disabled = (minDayMs.value !== null && ms < minDayMs.value)
      || (maxDayMs.value !== null && ms > maxDayMs.value)
    const isRangeStart = isRange && ms === lowMs
    const isRangeEnd = isRange && ms === highMs
    const isInRange = isRange && ms > lowMs && ms < highMs
    const isSelected = !isRange && lowMs !== null && ms === lowMs

    const yyyy = date.getFullYear()
    const mm = String(date.getMonth() + 1).padStart(2, '0')
    const dd = String(date.getDate()).padStart(2, '0')
    result.push({
      key: `${yyyy}-${mm}-${dd}`,
      date,
      day: date.getDate(),
      inMonth,
      disabled,
      isToday: ms === todayMs,
      isSelected,
      isRangeStart,
      isRangeEnd,
      isInRange,
      ariaLabel: `${yyyy}/${mm}/${dd}`,
    })
  }
  return result
})
</script>

<style lang="scss" scoped>
.date-calendar {
  background: var(--surface-100);
  border: 1px solid color-mix(in oklab, var(--card-border-color) 75%, transparent);
  border-radius: var(--radius-md);
  padding: 14px 14px 12px;
  user-select: none;
}

.calendar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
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
  margin-bottom: 6px;
}

.calendar-weekday {
  text-align: center;
  font-size: 0.78rem;
  font-weight: 500;
  color: var(--text-color-secondary);
  padding-block: 4px;
}

.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 3px;
}

.calendar-cell {
  height: 34px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-color);
  font-family: var(--ui-font-sans);
  font-size: 0.85rem;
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

  &.is-outside {
    color: var(--text-color-secondary);
    opacity: 0.42;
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
    background: var(--primary-container);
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
