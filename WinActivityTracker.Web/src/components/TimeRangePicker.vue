<template>
  <div class="time-range-picker">
    <!-- Duration: scrollable value + static i18n unit label -->
    <div class="duration-display" ref="durationEl" :class="{ 'easter-egg': !isValid }">
      <TimeWheel
        v-model="durationNum"
        :items="durationNumOptions"
        frameless
        auto-width
        :disabled="disabled"
        class="duration-value-wheel"
        @carry="(d) => carryDuration(d)"
      />
      <span class="duration-unit-label">{{ durationUnitLabel }}</span>
    </div>

    <!-- Arrow + wheels row -->
    <div class="picker-row">
      <!-- Start time wheels (left of arrow) -->
      <div class="wheels-row">
        <TimeWheel v-model="startYear"   :items="startYearOptions"   wide :disabled="disabled" :label="t('common.year')"    @carry="(d) => carry('start','year',d)" />
        <TimeWheel v-model="startMonth"  :items="startMonthOptions"       :disabled="disabled" :label="t('common.month')"   @carry="(d) => carry('start','month',d)" />
        <TimeWheel v-model="startDay"    :items="startDayOptions"         :disabled="disabled" :label="t('common.day')"     @carry="(d) => carry('start','day',d)" />
        <TimeWheel v-model="startHour"   :items="startHourOptions"        :disabled="disabled" :label="t('common.hour')"    @carry="(d) => carry('start','hour',d)" />
        <TimeWheel v-model="startMinute" :items="startMinuteOptions"      :disabled="disabled" :label="t('common.minute')"  @carry="(d) => carry('start','minute',d)" />
      </div>

      <!-- Arrow: width follows duration text width, animated.
           Width is placed on the wrapper so flex layout smoothly
           repositions the adjacent wheels during the transition. -->
      <div class="arrow-wrap" :style="{ width: arrowWidth + 'px' }">
        <svg class="arrow-h arrow-svg" width="100%" height="20" :viewBox="`0 0 ${Math.max(48, arrowWidth)} 20`">
          <line :x1="2" y1="10" :x2="Math.max(48, arrowWidth) - 14" y2="10" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
          <polyline :points="`${Math.max(48, arrowWidth) - 14},3 ${Math.max(48, arrowWidth) - 2},10 ${Math.max(48, arrowWidth) - 14},17`" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <svg class="arrow-v arrow-svg" :height="arrowWidth" width="20" :viewBox="`0 0 20 ${Math.max(48, arrowWidth)}`">
          <line x1="10" :y1="2" x2="10" :y2="Math.max(48, arrowWidth) - 14" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
          <polyline :points="`3,${Math.max(48, arrowWidth) - 14} 10,${Math.max(48, arrowWidth) - 2} 17,${Math.max(48, arrowWidth) - 14}`" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </div>

      <!-- End time wheels (right of arrow) -->
      <div class="wheels-row">
        <TimeWheel v-model="endYear"   :items="endYearOptions"   wide :disabled="disabled" :label="t('common.year')"    @carry="(d) => carry('end','year',d)" />
        <TimeWheel v-model="endMonth"  :items="endMonthOptions"       :disabled="disabled" :label="t('common.month')"   @carry="(d) => carry('end','month',d)" />
        <TimeWheel v-model="endDay"    :items="endDayOptions"         :disabled="disabled" :label="t('common.day')"     @carry="(d) => carry('end','day',d)" />
        <TimeWheel v-model="endHour"   :items="endHourOptions"        :disabled="disabled" :label="t('common.hour')"    @carry="(d) => carry('end','hour',d)" />
        <TimeWheel v-model="endMinute" :items="endMinuteOptions"      :disabled="disabled" :label="t('common.minute')"  @carry="(d) => carry('end','minute',d)" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useI18n } from '../i18n/index.js'
import TimeWheel from './TimeWheel.vue'
import {
  DURATION_UNIT_CAPS,
  DURATION_UNIT_MINS,
  DURATION_UNIT_ORDER,
  durationWheelValue,
  previousDurationValue,
} from '../utils/durationWheel.js'

const { t } = useI18n()

const props = defineProps({
  startDate: { type: Date, default: () => new Date(Date.now() - 3 * 60 * 60 * 1000) },
  endDate: { type: Date, default: () => new Date() },
  earliestDate: { type: Date, default: null },
  disabled: { type: Boolean, default: false }
})

const emit = defineEmits(['update:startDate', 'update:endDate', 'change'])

const now = ref(new Date())
let syncingExternalRange = false
let syncingDurationFromDates = false

const earliestYear = computed(() =>
  props.earliestDate ? props.earliestDate.getFullYear() : now.value.getFullYear() - 5
)
const earliestMonth = computed(() =>
  props.earliestDate ? props.earliestDate.getMonth() + 1 : 1
)
const earliestDay = computed(() =>
  props.earliestDate ? props.earliestDate.getDate() : 1
)

const startYearOptions = computed(() => range(earliestYear.value, now.value.getFullYear()))
const endYearOptions = computed(() => range(earliestYear.value, now.value.getFullYear()))

const startYear = ref(clamp(props.startDate.getFullYear(), earliestYear.value, now.value.getFullYear()))
const startMonth = ref(props.startDate.getMonth() + 1)
const startDay = ref(props.startDate.getDate())
const startHour = ref(props.startDate.getHours())
const startMinute = ref(props.startDate.getMinutes())

const endYear = ref(clamp(props.endDate.getFullYear(), earliestYear.value, now.value.getFullYear()))
const endMonth = ref(props.endDate.getMonth() + 1)
const endDay = ref(props.endDate.getDate())
const endHour = ref(props.endDate.getHours())
const endMinute = ref(props.endDate.getMinutes())

const easterEggMsg = ref('')
const isValid = ref(true)

const invalidEggKeys = [
  'history.easterEgg.reverseClock',
  'history.easterEgg.doctorStrange',
  'history.easterEgg.lightSpeed'
]

const zeroEggKeys = [
  'history.easterEgg.zeroDraw',
  'history.easterEgg.zeroLog',
  'history.easterEgg.zeroFine',
  'history.easterEgg.zeroHard',
  'history.easterEgg.zeroInteresting',
  'history.easterEgg.zeroWhat',
  'history.easterEgg.zeroQuestion'
]

function pickEasterEgg(durationMs) {
  const keys = durationMs === 0 ? zeroEggKeys : invalidEggKeys
  const key = keys[Math.floor(Math.random() * keys.length)]
  easterEggMsg.value = t(key)
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate()
}

function range(from, to) {
  const arr = []
  for (let i = from; i <= to; i++) arr.push(i)
  return arr
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val))
}

const startDateTime = computed(() => {
  return new Date(startYear.value, startMonth.value - 1, startDay.value, startHour.value, startMinute.value)
})

const endDateTime = computed(() => {
  return new Date(endYear.value, endMonth.value - 1, endDay.value, endHour.value, endMinute.value)
})

// ── Duration wheels ──

const durationNum = ref(1)
const durationUnitWheel = ref('Min')
const durationUnitOptions = DURATION_UNIT_ORDER

const unitI18nKeys = {
  Min: 'common.minute',
  H: 'common.hour',
  D: 'common.day'
}

const durationUnitLabel = computed(() => t(unitI18nKeys[durationUnitWheel.value] || 'common.minute'))

// Keep three units of headroom before carrying: 180m→3h, 72h→3d.
// When the user scrolls past the cap, TimeWheel fires @carry;
// carryDuration then converts to the next-larger unit.
const durationNumOptions = computed(() => {
  const earliest = props.earliestDate ? props.earliestDate.getTime() : 0
  const maxMs = now.value.getTime() - earliest
  if (maxMs <= 0) return [1]
  let max
  switch (durationUnitWheel.value) {
    case 'Min': max = Math.floor(maxMs / 60000); break
    case 'H':   max = Math.floor(maxMs / 3600000); break
    case 'D':   max = Math.floor(maxMs / 86400000); break
  }
  const cap = DURATION_UNIT_CAPS[durationUnitWheel.value] ?? max
  const min = DURATION_UNIT_MINS[durationUnitWheel.value] || 1
  const current = Number(durationNum.value)
  const upper = Math.min(cap, Math.max(min, max))
  // Days have no unit above them. Keep neighboring days reachable without
  // rendering an item for every day in decades of history.
  const options = durationUnitWheel.value === 'D'
    ? range(Math.max(min, current - 100), Math.min(upper, current + 100))
    : range(min, upper)
  // Keep a synchronized value available when the selectable history window is
  // shorter than the normal cap. The displayed unit may be a floored summary;
  // synchronizing it never rewrites the exact external start/end timestamps.
  if (Number.isFinite(current) && current > 0 && !options.includes(current)) {
    options.push(current)
    options.sort((left, right) => left - right)
  }
  return options
})

watch(durationNumOptions, (opts) => {
  if (!opts.includes(durationNum.value)) {
    carryGuard = true
    durationNum.value = opts[opts.length - 1]
    nextTick(() => { carryGuard = false })
  }
})

watch(durationUnitWheel, () => {
  const opts = durationNumOptions.value
  if (!opts.includes(durationNum.value)) {
    carryGuard = true
    durationNum.value = opts[opts.length - 1]
    nextTick(() => { carryGuard = false })
  }
})

let suppressDateSync = false
let lastCarryDelta = 0
let carryGuard = false

function syncDurationFromDates() {
  const ms = endDateTime.value.getTime() - startDateTime.value.getTime()
  const absMs = Math.max(0, ms)
  const minutes = Math.max(1, Math.round(absMs / 60000))
  const wheelValue = durationWheelValue(minutes)

  carryGuard = true
  syncingDurationFromDates = true
  durationUnitWheel.value = wheelValue.unit
  durationNum.value = wheelValue.value
  nextTick(() => {
    carryGuard = false
    syncingDurationFromDates = false
  })
}

function setStartDate(ts) {
  const earliest = props.earliestDate ? props.earliestDate.getTime() : 0
  const start = new Date(Math.max(earliest, ts))
  const refs = sideRefs.start
  refs.year.value   = start.getFullYear()
  refs.month.value  = start.getMonth() + 1
  refs.day.value    = start.getDate()
  refs.hour.value   = start.getHours()
  refs.minute.value = start.getMinutes()
}

function setEndDate(ts) {
  const end = new Date(ts > now.value.getTime() ? now.value.getTime() : ts)
  const refs = sideRefs.end
  refs.year.value   = end.getFullYear()
  refs.month.value  = end.getMonth() + 1
  refs.day.value    = end.getDate()
  refs.hour.value   = end.getHours()
  refs.minute.value = end.getMinutes()
}

function applyDurationToRange() {
  suppressDateSync = true
  nextTick(() => { suppressDateSync = false })

  let ms = durationNum.value
  switch (durationUnitWheel.value) {
    case 'Min': ms *= 60000; break
    case 'H':   ms *= 3600000; break
    case 'D':   ms *= 86400000; break
  }

  const currentStart = startDateTime.value.getTime()
  const currentEnd = endDateTime.value.getTime()
  const currentDuration = Math.max(1, currentEnd - currentStart)
  const earliest = props.earliestDate ? props.earliestDate.getTime() : 0

  const increasing = lastCarryDelta !== 0 ? lastCarryDelta > 0 : ms > currentDuration

  if (increasing) {
    const newEnd = currentStart + ms
    if (newEnd <= now.value.getTime()) {
      setEndDate(newEnd)
    } else {
      setEndDate(now.value.getTime())
      setStartDate(now.value.getTime() - ms)
    }
  } else {
    const newStart = currentEnd - ms
    if (newStart >= earliest) {
      setStartDate(newStart)
    } else {
      setStartDate(earliest)
      const altEnd = earliest + ms
      setEndDate(Math.min(altEnd, now.value.getTime()))
    }
  }
}

function carryDuration(direction) {
  if (carryGuard) return
  const units = durationUnitOptions
  const idx = units.indexOf(durationUnitWheel.value)

  if (direction > 0 && idx < units.length - 1) {
    // Exhausting available history is not a unit boundary (e.g. only 90m exist).
    if (durationNum.value < DURATION_UNIT_CAPS[durationUnitWheel.value]) return
    // Carry UP to next larger unit
    carryGuard = true
    lastCarryDelta = 1
    const currentVal = durationNum.value
    let converted = currentVal
    if (durationUnitWheel.value === 'Min') converted = Math.floor(converted / 60)
    else if (durationUnitWheel.value === 'H') converted = Math.floor(converted / 24)
    durationUnitWheel.value = units[idx + 1]
    const newOpts = durationNumOptions.value
    durationNum.value = clamp(converted, DURATION_UNIT_MINS[durationUnitWheel.value], newOpts[newOpts.length - 1])
    nextTick(() => { carryGuard = false })
  } else if (direction < 0 && idx > 0) {
    // Carry DOWN to next smaller unit
    carryGuard = true
    lastCarryDelta = -1
    const previous = previousDurationValue(durationUnitWheel.value)
    durationUnitWheel.value = previous.unit
    durationNum.value = previous.value
    nextTick(() => { carryGuard = false })
  }
}

// Normalize a unit boundary synchronously before the duration watcher applies
// it to the range. TimeWheel waits for that accepted value between drag steps.
watch(durationNum, (newVal) => {
  if (carryGuard) return
  const units = durationUnitOptions
  const idx = units.indexOf(durationUnitWheel.value)
  const cap = DURATION_UNIT_CAPS[durationUnitWheel.value]

  if (newVal === cap && idx < units.length - 1) {
    carryDuration(1)
  }
}, { flush: 'sync' })

watch([durationNum, durationUnitWheel], () => {
  if (syncingDurationFromDates || syncingExternalRange) {
    lastCarryDelta = 0
    return
  }
  applyDurationToRange()
  lastCarryDelta = 0
  emitChange()
})

watch([startDateTime, endDateTime], () => {
  if (suppressDateSync) return
  syncDurationFromDates()
})

// ── Context-sensitive option lists for START ──

const startMonthOptions = computed(() => {
  const min = startYear.value === earliestYear.value ? earliestMonth.value : 1
  const max = startYear.value === now.value.getFullYear() ? now.value.getMonth() + 1 : 12
  return range(min, max)
})

const startDayOptions = computed(() => {
  const maxDay = daysInMonth(startYear.value, startMonth.value)
  let min = 1
  let max = maxDay
  if (startYear.value === earliestYear.value && startMonth.value === earliestMonth.value) {
    min = earliestDay.value
  }
  if (startYear.value === now.value.getFullYear() && startMonth.value === now.value.getMonth() + 1) {
    max = Math.min(maxDay, now.value.getDate())
  }
  return range(min, max)
})

const startHourOptions = computed(() => {
  const max = (startYear.value === now.value.getFullYear() &&
    startMonth.value === now.value.getMonth() + 1 &&
    startDay.value === now.value.getDate()) ? now.value.getHours() : 23
  return range(0, max)
})

const startMinuteOptions = computed(() => {
  const max = (startYear.value === now.value.getFullYear() &&
    startMonth.value === now.value.getMonth() + 1 &&
    startDay.value === now.value.getDate() &&
    startHour.value === now.value.getHours()) ? now.value.getMinutes() : 59
  return range(0, max)
})

const endMonthOptions = computed(() => {
  const min = endYear.value === earliestYear.value ? earliestMonth.value : 1
  const max = endYear.value === now.value.getFullYear() ? now.value.getMonth() + 1 : 12
  return range(min, max)
})

const endDayOptions = computed(() => {
  const maxDay = daysInMonth(endYear.value, endMonth.value)
  let min = 1
  let max = maxDay
  if (endYear.value === earliestYear.value && endMonth.value === earliestMonth.value) {
    min = earliestDay.value
  }
  if (endYear.value === now.value.getFullYear() && endMonth.value === now.value.getMonth() + 1) {
    max = Math.min(maxDay, now.value.getDate())
  }
  return range(min, max)
})

const endHourOptions = computed(() => {
  const max = (endYear.value === now.value.getFullYear() &&
    endMonth.value === now.value.getMonth() + 1 &&
    endDay.value === now.value.getDate()) ? now.value.getHours() : 23
  return range(0, max)
})

const endMinuteOptions = computed(() => {
  const max = (endYear.value === now.value.getFullYear() &&
    endMonth.value === now.value.getMonth() + 1 &&
    endDay.value === now.value.getDate() &&
    endHour.value === now.value.getHours()) ? now.value.getMinutes() : 59
  return range(0, max)
})

// ── Auto-carry / borrow ──

const sideRefs = {
  start: { year: startYear, month: startMonth, day: startDay, hour: startHour, minute: startMinute },
  end:   { year: endYear,   month: endMonth,   day: endDay,   hour: endHour,   minute: endMinute }
}

function carry(side, unit, delta) {
  const date = side === 'start' ? startDateTime.value : endDateTime.value
  const newDate = new Date(date)

  switch (unit) {
    case 'minute': newDate.setMinutes(newDate.getMinutes() + delta); break
    case 'hour':   newDate.setHours(newDate.getHours() + delta); break
    case 'day':    newDate.setDate(newDate.getDate() + delta); break
    case 'month':
      {
        const d = newDate.getDate()
        newDate.setDate(1)
        newDate.setMonth(newDate.getMonth() + delta)
        const maxD = daysInMonth(newDate.getFullYear(), newDate.getMonth() + 1)
        newDate.setDate(Math.min(d, maxD))
      }
      break
    case 'year':
      {
        const m = newDate.getMonth()
        const d = newDate.getDate()
        newDate.setFullYear(newDate.getFullYear() + delta)
        if (m === 1 && d === 29 && daysInMonth(newDate.getFullYear(), 2) === 28) {
          newDate.setMonth(1)
          newDate.setDate(28)
        }
      }
      break
  }

  const earliest = props.earliestDate || new Date(0)
  if (newDate < earliest) return
  if (newDate > now.value) return

  if (side === 'start' && newDate >= endDateTime.value) return
  if (side === 'end'   && newDate <= startDateTime.value) return

  const refs = sideRefs[side]
  refs.year.value   = newDate.getFullYear()
  refs.month.value  = newDate.getMonth() + 1
  refs.day.value    = newDate.getDate()
  refs.hour.value   = newDate.getHours()
  refs.minute.value = newDate.getMinutes()
}

watch(startMonthOptions, (opts) => { if (!opts.includes(startMonth.value)) startMonth.value = opts[opts.length - 1] })
watch(startYearOptions, (opts) => { if (!opts.includes(startYear.value)) startYear.value = opts[0] })
watch(startDayOptions, (opts) => { if (!opts.includes(startDay.value)) startDay.value = opts[opts.length - 1] })
watch(startHourOptions, (opts) => { if (!opts.includes(startHour.value)) startHour.value = opts[opts.length - 1] })
watch(startMinuteOptions, (opts) => { if (!opts.includes(startMinute.value)) startMinute.value = opts[opts.length - 1] })
watch(endMonthOptions, (opts) => { if (!opts.includes(endMonth.value)) endMonth.value = opts[opts.length - 1] })
watch(endYearOptions, (opts) => { if (!opts.includes(endYear.value)) endYear.value = opts[opts.length - 1] })
watch(endDayOptions, (opts) => { if (!opts.includes(endDay.value)) endDay.value = opts[opts.length - 1] })
watch(endHourOptions, (opts) => { if (!opts.includes(endHour.value)) endHour.value = opts[opts.length - 1] })
watch(endMinuteOptions, (opts) => { if (!opts.includes(endMinute.value)) endMinute.value = opts[opts.length - 1] })

function validate() {
  const start = startDateTime.value
  const end = endDateTime.value
  const wasValid = isValid.value

  if (start >= end) {
    isValid.value = false
    if (wasValid) pickEasterEgg(end - start)
    return false
  }
  if (start < (props.earliestDate || new Date(0))) {
    isValid.value = false
    if (wasValid) pickEasterEgg(end - start)
    return false
  }
  if (end > now.value) {
    isValid.value = false
    if (wasValid) pickEasterEgg(end - start)
    return false
  }
  isValid.value = true
  easterEggMsg.value = ''
  return true
}

// ── Arrow width follows duration display width ──

const durationEl = ref(null)
const arrowWidth = ref(48)

function updateArrowWidth() {
  if (durationEl.value) {
    arrowWidth.value = Math.max(48, durationEl.value.offsetWidth)
  }
}

watch([durationNum, durationUnitWheel], updateArrowWidth, { flush: 'post' })

let nowTimer = null
let durationResizeObserver = null
function refreshNow() {
  now.value = new Date()
}
function handleVisibilityChange() {
  if (!document.hidden) refreshNow()
}

onMounted(() => {
  refreshNow()
  nowTimer = setInterval(refreshNow, 60_000)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  if (typeof ResizeObserver !== 'undefined' && durationEl.value) {
    durationResizeObserver = new ResizeObserver(updateArrowWidth)
    durationResizeObserver.observe(durationEl.value)
  }
  nextTick(updateArrowWidth)
})

onUnmounted(() => {
  if (nowTimer) clearInterval(nowTimer)
  durationResizeObserver?.disconnect()
  document.removeEventListener('visibilitychange', handleVisibilityChange)
})

// ── Emit ──

function emitChange() {
  if (syncingExternalRange) return
  emit('update:startDate', startDateTime.value)
  emit('update:endDate', endDateTime.value)
  validate()
  emit('change', {
    start: startDateTime.value,
    end: endDateTime.value,
    valid: isValid.value,
    easterEgg: easterEggMsg.value
  })
}

watch([startYear, startMonth, startDay, startHour, startMinute], emitChange)
watch([endYear, endMonth, endDay, endHour, endMinute], emitChange)

// Keep the wheel controls in sync when the timeline changes the range through
// its existing drag behavior. This preserves the original wheel interaction.
function setRange(start, end) {
  if (!(start instanceof Date) || !(end instanceof Date)) return
  syncingExternalRange = true
  suppressDateSync = true
  carryGuard = true

  startYear.value = start.getFullYear()
  startMonth.value = start.getMonth() + 1
  startDay.value = start.getDate()
  startHour.value = start.getHours()
  startMinute.value = start.getMinutes()
  endYear.value = end.getFullYear()
  endMonth.value = end.getMonth() + 1
  endDay.value = end.getDate()
  endHour.value = end.getHours()
  endMinute.value = end.getMinutes()
  syncDurationFromDates()
  validate()

  nextTick(() => {
    syncingExternalRange = false
    suppressDateSync = false
    carryGuard = false
    updateArrowWidth()
  })
}

watch([
  () => props.startDate?.getTime(),
  () => props.endDate?.getTime(),
], ([startMs, endMs]) => {
  if (syncingExternalRange || !Number.isFinite(startMs) || !Number.isFinite(endMs)) return
  if (startDateTime.value.getTime() === startMs && endDateTime.value.getTime() === endMs) return
  setRange(new Date(startMs), new Date(endMs))
})

watch(() => props.earliestDate?.getTime(), earliestMs => {
  if (!Number.isFinite(earliestMs) || startDateTime.value.getTime() >= earliestMs) return
  const endMs = Math.max(endDateTime.value.getTime(), earliestMs + 60_000)
  setRange(new Date(earliestMs), new Date(Math.min(endMs, now.value.getTime())))
})

defineExpose({ setRange, refreshNow })

// ── Initialise duration wheels from props ──

syncDurationFromDates()
</script>

<style lang="scss" scoped>
.time-range-picker {
  // Sits on the page ground like the Dashboard period selector; the wheels
  // carry their own frames, so an extra light box around them is redundant.
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 4px 20px 8px;
}

.duration-display {
  display: flex;
  align-items: baseline;
  gap: 2px;
  color: var(--primary-ink);
  margin-bottom: 6px;

  &.easter-egg {
    color: var(--danger-color, #E76F51);
    animation: shake 0.5s ease-in-out;
  }
}

.duration-value-wheel {
  font-size: 2.2rem;
  font-weight: 700;
  line-height: 1;
}

.duration-unit-label {
  font-size: 1rem;
  font-weight: 600;
}

@keyframes shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-4px); }
  40% { transform: translateX(4px); }
  60% { transform: translateX(-4px); }
  80% { transform: translateX(4px); }
}

.picker-row {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: center;
}

.wheels-row {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}

.arrow-wrap {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--primary-ink);
  transition: width 0.28s cubic-bezier(0.4, 0, 0.2, 1);
  will-change: width;

  .arrow-v {
    display: none;
  }
}

.arrow-svg {
  transition: width 0.28s cubic-bezier(0.4, 0, 0.2, 1),
              height 0.28s cubic-bezier(0.4, 0, 0.2, 1);
}

@media (max-width: 900px) {
  .picker-row {
    flex-direction: column;
    gap: 8px;
  }

  .duration-value-wheel {
    font-size: 1.6rem;
  }

  .duration-unit-label {
    font-size: 0.85rem;
  }

  .arrow-wrap {
    .arrow-h { display: none; }
    .arrow-v { display: block; }
  }
}

@media (max-width: 520px) {
  .time-range-picker {
    padding: 10px;
  }

  .wheels-row {
    gap: 2px;
  }
}
</style>
