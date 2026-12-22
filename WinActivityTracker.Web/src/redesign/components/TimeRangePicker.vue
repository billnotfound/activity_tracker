<template>
  <div class="time-range-picker" :class="{ disabled }">
    <button
      ref="triggerRef"
      type="button"
      class="range-trigger-btn"
      :class="{ open }"
      :disabled="disabled"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :aria-label="t('datePicker.selectRange')"
      @click="toggle"
    >
      <span class="trigger-preset">
        <Calendar :size="15" class="trigger-icon" aria-hidden="true" />
        <span class="trigger-label">{{ triggerLabel }}</span>
      </span>
      <span class="range-bar-divider" aria-hidden="true"></span>
      <span class="range-readout">
        <span class="readout-ts">{{ formatDateTime(committedStart) }}</span>
        <span class="readout-sep" aria-hidden="true">→</span>
        <span class="readout-ts">{{ formatDateTime(committedEnd) }}</span>
        <span class="readout-duration">{{ durationSummary }}</span>
      </span>
      <ChevronDown :size="15" class="trigger-chevron" :class="{ open }" aria-hidden="true" />
    </button>

    <Teleport to="body">
      <Transition name="picker-pop">
        <div
          v-if="open"
          ref="popoverRef"
          class="time-range-popover"
          :style="popoverStyle"
          role="dialog"
          :aria-label="t('datePicker.selectRange')"
        >
          <!-- Row 1: quick presets -->
          <div class="preset-strip" role="group" :aria-label="t('datePicker.selectRange')">
            <button
              v-for="preset in presets"
              :key="preset.key"
              type="button"
              class="preset-chip"
              :class="{ active: draftPreset === preset.key }"
              @click="applyPreset(preset.key)"
            >
              {{ preset.label }}
            </button>
          </div>

          <!-- Row 2: left date/time inputs + right monthly calendar -->
          <div class="popover-body">
            <div class="popover-left">
              <div class="left-caption">{{ t('datePicker.supportsDateTime') }}</div>

              <div
                class="endpoint-card"
                :class="{ active: activeField === 'start' }"
                @click="activeField = 'start'"
              >
                <span class="endpoint-label">{{ t('datePicker.startTime') }}</span>
                <div class="endpoint-inputs">
                  <input
                    v-model="draftStartDateStr"
                    type="date"
                    class="native-dt-input date-input"
                    :min="minDateStr"
                    :max="maxDateStr"
                    :aria-label="`${t('datePicker.startTime')} ${t('common.day')}`"
                    @focus="activeField = 'start'"
                    @input="onManualStartInput"
                  />
                  <input
                    v-model="draftStartTimeStr"
                    type="time"
                    step="60"
                    class="native-dt-input time-input"
                    :aria-label="`${t('datePicker.startTime')} ${t('common.hour')}`"
                    @focus="activeField = 'start'"
                    @input="onManualStartInput"
                  />
                </div>
              </div>

              <div
                class="endpoint-card"
                :class="{ active: activeField === 'end', 'is-following': draftFollowNow }"
                @click="activeField = 'end'"
              >
                <span class="endpoint-label">{{ t('datePicker.endTime') }}</span>
                <div class="endpoint-inputs">
                  <input
                    v-model="draftEndDateStr"
                    type="date"
                    class="native-dt-input date-input"
                    :min="minDateStr"
                    :max="maxDateStr"
                    :aria-label="`${t('datePicker.endTime')} ${t('common.day')}`"
                    @focus="activeField = 'end'"
                    @input="onManualEndInput"
                  />
                  <input
                    v-model="draftEndTimeStr"
                    type="time"
                    step="60"
                    class="native-dt-input time-input"
                    :aria-label="`${t('datePicker.endTime')} ${t('common.hour')}`"
                    @focus="activeField = 'end'"
                    @input="onManualEndInput"
                  />
                </div>
              </div>

              <label class="follow-now-row">
                <input v-model="draftFollowNow" type="checkbox" @change="onToggleFollowNow" />
                <span>{{ t('datePicker.followNow') }}</span>
              </label>

              <p v-if="!draftValid" class="range-error">{{ t('datePicker.invalidRange') }}</p>

              <div class="popover-actions">
                <button type="button" class="action-btn cancel-btn" @click="close">
                  {{ t('common.cancel') }}
                </button>
                <button
                  type="button"
                  class="action-btn confirm-btn"
                  :disabled="!draftValid"
                  @click="confirmSelection"
                >
                  {{ t('datePicker.confirm') }}
                </button>
              </div>
            </div>

            <div class="popover-right">
              <DateCalendar
                :range-start="draftStartObj"
                :range-end="draftEndObj"
                :min-date="minDateObj"
                :max-date="todayEndObj"
                :focus-date="calendarFocusDate"
                @select="onCalendarDaySelect"
              />
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { Calendar, ChevronDown } from '@lucide/vue'
import { useI18n } from '../../i18n/index.js'
import { fmtShortDur } from '../../utils/time.js'
import DateCalendar from './DateCalendar.vue'

const props = defineProps({
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  earliestDate: { type: Date, default: null },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['update:startDate', 'update:endDate', 'change'])
const { t } = useI18n()

const triggerRef = ref(null)
const popoverRef = ref(null)
const open = ref(false)
const popoverStyle = ref({})

const committedStart = ref(new Date(props.startDate.getTime()))
const committedEnd = ref(new Date(props.endDate.getTime()))
const committedPreset = ref('3h')
const committedFollowNow = ref(false)

const activeField = ref('start') // 'start' | 'end'
const draftPreset = ref('3h')
const draftFollowNow = ref(false)
const draftStartDateStr = ref('')
const draftStartTimeStr = ref('')
const draftEndDateStr = ref('')
const draftEndTimeStr = ref('')
const calendarFocusDate = ref(new Date())

let syncingExternalRange = false

const presets = computed(() => [
  { key: 'today', label: t('datePicker.preset.today') },
  { key: '3h', label: t('datePicker.preset.3h') },
  { key: '24h', label: t('datePicker.preset.24h') },
  { key: '7d', label: t('datePicker.preset.7d') },
  { key: '14d', label: t('datePicker.preset.14d') },
  { key: '30d', label: t('datePicker.preset.30d') },
  { key: 'all', label: t('datePicker.preset.all') },
])

function pad2(n) {
  return String(n).padStart(2, '0')
}

function toYmd(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function toHm(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

function formatDateTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '—'
  return `${date.getFullYear()}/${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

function parseLocalDateTime(ymd, hm) {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''))
  const tm = /^(\d{2}):(\d{2})$/.exec(String(hm || ''))
  if (!dm || !tm) return null
  const date = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]), 0, 0)
  return Number.isNaN(date.getTime()) ? null : date
}

const minDateObj = computed(() => {
  if (!(props.earliestDate instanceof Date)) return null
  return new Date(props.earliestDate.getFullYear(), props.earliestDate.getMonth(), props.earliestDate.getDate())
})

const todayEndObj = computed(() => {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
})

const minDateStr = computed(() => (minDateObj.value ? toYmd(minDateObj.value) : undefined))
const maxDateStr = computed(() => toYmd(todayEndObj.value))

const draftStartObj = computed(() => parseLocalDateTime(draftStartDateStr.value, draftStartTimeStr.value))
const draftEndObj = computed(() => parseLocalDateTime(draftEndDateStr.value, draftEndTimeStr.value))
const draftValid = computed(() => Boolean(
  draftStartObj.value
  && draftEndObj.value
  && draftEndObj.value.getTime() > draftStartObj.value.getTime()
))

const triggerLabel = computed(() => {
  const match = presets.value.find(p => p.key === committedPreset.value)
  return match ? match.label : t('datePicker.custom')
})

const durationSummary = computed(() => {
  const sec = Math.max(0, Math.round((committedEnd.value.getTime() - committedStart.value.getTime()) / 1000))
  return fmtShortDur(sec)
})

function clampStartToEarliest(date) {
  if (props.earliestDate instanceof Date && date.getTime() < props.earliestDate.getTime()) {
    return new Date(props.earliestDate.getTime())
  }
  return date
}

function computePresetRange(key) {
  const now = new Date()
  now.setSeconds(0, 0)
  const end = new Date(now.getTime())
  let start
  switch (key) {
    case 'today':
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
      break
    case '3h':
      start = new Date(now.getTime() - 3 * 3600 * 1000)
      break
    case '24h':
      start = new Date(now.getTime() - 24 * 3600 * 1000)
      break
    case '7d':
      start = new Date(now.getTime() - 7 * 24 * 3600 * 1000)
      break
    case '14d':
      start = new Date(now.getTime() - 14 * 24 * 3600 * 1000)
      break
    case '30d':
      start = new Date(now.getTime() - 30 * 24 * 3600 * 1000)
      break
    case 'all':
      start = props.earliestDate instanceof Date
        ? new Date(props.earliestDate.getTime())
        : new Date(now.getTime() - 30 * 24 * 3600 * 1000)
      break
    default:
      start = new Date(now.getTime() - 3 * 3600 * 1000)
  }
  start = clampStartToEarliest(start)
  if (start.getTime() >= end.getTime()) {
    start = new Date(end.getTime() - 2 * 60 * 1000)
  }
  return { start, end }
}

function syncDraftFromCommitted() {
  draftStartDateStr.value = toYmd(committedStart.value)
  draftStartTimeStr.value = toHm(committedStart.value)
  draftEndDateStr.value = toYmd(committedEnd.value)
  draftEndTimeStr.value = toHm(committedEnd.value)
  draftPreset.value = committedPreset.value
  draftFollowNow.value = committedFollowNow.value
  calendarFocusDate.value = new Date(committedEnd.value.getTime())
  activeField.value = 'start'
}

function applyPreset(key) {
  const { start, end } = computePresetRange(key)
  draftPreset.value = key
  draftStartDateStr.value = toYmd(start)
  draftStartTimeStr.value = toHm(start)
  draftEndDateStr.value = toYmd(end)
  draftEndTimeStr.value = toHm(end)
  calendarFocusDate.value = new Date(end.getTime())
}

function onManualStartInput() {
  draftPreset.value = null
  if (draftStartObj.value) {
    calendarFocusDate.value = new Date(draftStartObj.value.getTime())
  }
}

function onManualEndInput() {
  draftPreset.value = null
  draftFollowNow.value = false
  if (draftEndObj.value) {
    calendarFocusDate.value = new Date(draftEndObj.value.getTime())
  }
}

function onToggleFollowNow() {
  if (draftFollowNow.value) {
    const now = new Date()
    draftEndDateStr.value = toYmd(now)
    draftEndTimeStr.value = toHm(now)
    calendarFocusDate.value = new Date(now.getTime())
  }
}

function onCalendarDaySelect(dayDate) {
  const pickedYmd = toYmd(dayDate)
  draftPreset.value = null
  if (activeField.value === 'start') {
    draftStartDateStr.value = pickedYmd
    if (draftEndDateStr.value && pickedYmd > draftEndDateStr.value && !draftFollowNow.value) {
      draftEndDateStr.value = pickedYmd
    }
    activeField.value = 'end'
  } else {
    draftFollowNow.value = false
    if (draftStartDateStr.value && pickedYmd < draftStartDateStr.value) {
      draftEndDateStr.value = draftStartDateStr.value
      draftStartDateStr.value = pickedYmd
    } else {
      draftEndDateStr.value = pickedYmd
    }
  }
}

function confirmSelection() {
  if (!draftValid.value) return
  let start = new Date(draftStartObj.value.getTime())
  let end = draftFollowNow.value ? new Date() : new Date(draftEndObj.value.getTime())
  if (end.getTime() <= start.getTime()) return

  committedStart.value = start
  committedEnd.value = end
  committedPreset.value = draftPreset.value
  committedFollowNow.value = draftFollowNow.value

  close()
  emitRangeChange(start, end)
}

function emitRangeChange(start, end) {
  if (syncingExternalRange) return
  emit('update:startDate', start)
  emit('update:endDate', end)
  emit('change', {
    start,
    end,
    valid: end.getTime() > start.getTime(),
    easterEgg: '',
  })
}

function updatePosition() {
  const trigger = triggerRef.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  const vw = window.innerWidth
  const panelWidth = Math.min(668, vw - 24)
  const estHeight = vw < 700 ? 660 : 424
  const spaceBelow = window.innerHeight - rect.bottom - 12
  const openAbove = spaceBelow < estHeight && rect.top > spaceBelow
  const left = Math.max(12, Math.min(vw - panelWidth - 12, rect.left))
  popoverStyle.value = {
    width: `${Math.round(panelWidth)}px`,
    left: `${Math.round(left)}px`,
    transformOrigin: openAbove ? 'bottom left' : 'top left',
    ...(openAbove
      ? { bottom: `${Math.round(window.innerHeight - rect.top + 8)}px` }
      : { top: `${Math.round(rect.bottom + 8)}px` }),
  }
}

function onOutsidePointerDown(event) {
  if (!open.value) return
  const target = event?.target
  if (target instanceof Node && (triggerRef.value?.contains(target) || popoverRef.value?.contains(target))) return
  close()
}

function onKeyDown(event) {
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    close()
    triggerRef.value?.focus()
  }
}

function onViewportChange(event) {
  if (!open.value) return
  const target = event?.target
  if (target instanceof Node && popoverRef.value?.contains(target)) return
  updatePosition()
}

async function openPopover() {
  if (props.disabled) return
  syncDraftFromCommitted()
  open.value = true
  updatePosition()
  window.addEventListener('pointerdown', onOutsidePointerDown, true)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
  await nextTick()
  updatePosition()
}

function close() {
  if (!open.value) return
  open.value = false
  window.removeEventListener('pointerdown', onOutsidePointerDown, true)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
}

function toggle() {
  if (open.value) close()
  else openPopover()
}

function detectMatchingPreset(start, end) {
  const diffMin = Math.round((end.getTime() - start.getTime()) / 60000)
  const nearNow = Math.abs(Date.now() - end.getTime()) < 5 * 60 * 1000
  if (nearNow && Math.abs(diffMin - 180) <= 2) return '3h'
  if (nearNow && Math.abs(diffMin - 1440) <= 5) return '24h'
  if (nearNow && Math.abs(diffMin - 7 * 1440) <= 15) return '7d'
  if (nearNow && Math.abs(diffMin - 14 * 1440) <= 30) return '14d'
  if (nearNow && Math.abs(diffMin - 30 * 1440) <= 60) return '30d'
  return null
}

// 供 History.vue 在拖拽缩放时间线时同步回显时间范围
function setRange(start, end) {
  if (!(start instanceof Date) || !(end instanceof Date)) return
  syncingExternalRange = true
  committedStart.value = new Date(start.getTime())
  committedEnd.value = new Date(end.getTime())
  committedPreset.value = detectMatchingPreset(start, end)
  if (open.value) syncDraftFromCommitted()
  nextTick(() => { syncingExternalRange = false })
}

function refreshNow() {
  if (!committedFollowNow.value) return
  const now = new Date()
  if (committedPreset.value) {
    const { start, end } = computePresetRange(committedPreset.value)
    committedStart.value = start
    committedEnd.value = end
    emitRangeChange(start, end)
  } else if (now.getTime() > committedStart.value.getTime()) {
    committedEnd.value = now
    emitRangeChange(committedStart.value, now)
  }
}

watch([
  () => props.startDate?.getTime(),
  () => props.endDate?.getTime(),
], ([startMs, endMs]) => {
  if (syncingExternalRange || !Number.isFinite(startMs) || !Number.isFinite(endMs)) return
  if (committedStart.value.getTime() === startMs && committedEnd.value.getTime() === endMs) return
  setRange(new Date(startMs), new Date(endMs))
})

onUnmounted(close)

defineExpose({ setRange, refreshNow })
</script>

<style lang="scss" scoped>
.time-range-picker {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  width: fit-content;
  max-width: 100%;
  gap: 10px 14px;
  padding: 8px 10px;
  background-color: var(--card-bg);
  border: var(--card-border-width) solid var(--card-border-color);
  border-radius: var(--radius-card);
  box-shadow: var(--card-shadow);
  transition:
    border-color var(--motion-normal) var(--motion-standard),
    border-radius var(--motion-normal) var(--motion-standard);

  &.disabled {
    opacity: 0.55;
  }
}

.range-trigger-btn {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  min-height: 40px;
  max-width: 100%;
  padding: 6px 14px;
  border: 1px solid var(--control-border);
  border-bottom-color: var(--control-border-bottom);
  border-radius: var(--radius-control);
  background: color-mix(in oklab, var(--settings-input-bg) var(--surface-control-alpha, 100%), transparent);
  color: var(--settings-input-text);
  font-family: var(--ui-font-sans);
  font-size: 0.9rem;
  font-weight: 500;
  text-align: left;
  box-shadow: var(--control-shadow);
  cursor: pointer;
  transition:
    background-color var(--motion-fast) var(--motion-standard),
    border-color var(--motion-fast) var(--motion-standard),
    box-shadow var(--motion-fast) var(--motion-standard);

  &:hover:not(:disabled) {
    background: var(--control-bg-hover);
    border-color: color-mix(in oklab, var(--primary-color) 52%, var(--control-border));
  }

  &.open {
    border-color: var(--primary-color);
    box-shadow: 0 0 0 2px color-mix(in oklab, var(--primary-color) 20%, transparent);
  }

  &:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  &:disabled {
    cursor: not-allowed;
  }
}

.trigger-preset {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}

.trigger-icon,
.trigger-chevron {
  color: var(--text-color-secondary);
  flex-shrink: 0;
  transition: transform 180ms var(--motion-standard), color var(--motion-fast) var(--motion-standard);
}

.trigger-chevron {
  margin-inline-start: 2px;
}

.trigger-chevron.open {
  transform: rotate(180deg);
  color: var(--primary-color);
}

.range-bar-divider {
  width: 1px;
  height: 18px;
  background: var(--card-border-color);
  flex-shrink: 0;
}

.range-readout {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  color: var(--text-color);
  font-size: 0.88rem;
  font-variant-numeric: tabular-nums;
}

.readout-ts {
  font-weight: 500;
  white-space: nowrap;
}

.readout-sep {
  color: var(--text-color-secondary);
}

.readout-duration {
  padding: 2px 9px;
  border-radius: var(--radius-pill);
  background: var(--container-primary-bg);
  color: var(--on-primary-container);
  font-size: 0.78rem;
  font-weight: 600;
  white-space: nowrap;
}

@media (max-width: 640px) {
  .range-bar-divider {
    display: none;
  }

  .range-trigger-btn {
    width: 100%;
    justify-content: space-between;
  }
}
</style>

<style lang="scss">
.time-range-popover {
  position: fixed;
  z-index: 2500;
  padding: 16px;
  border: var(--flyout-border);
  border-radius: var(--radius-lg);
  background-color: var(--flyout-bg);
  background-image: var(--card-acrylic-noise, none);
  background-size: 128px 128px;
  backdrop-filter: var(--flyout-blur);
  box-shadow: var(--flyout-shadow);
  display: grid;
  gap: 14px;
}

.preset-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--card-border-color);
}

.preset-chip {
  height: 32px;
  padding: 0 13px;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-control);
  background: var(--control-bg);
  color: var(--text-color);
  font-family: var(--ui-font-sans);
  font-size: 0.84rem;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color var(--motion-fast) var(--motion-standard),
    border-color var(--motion-fast) var(--motion-standard),
    color var(--motion-fast) var(--motion-standard);

  &:hover {
    background: var(--state-hover);
    border-color: color-mix(in oklab, var(--primary-color) 52%, var(--control-border));
  }

  &.active {
    border-color: var(--primary-color);
    background: var(--container-primary-bg);
    color: var(--on-primary-container);
    font-weight: 600;
  }

  &:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
}

.popover-body {
  display: grid;
  grid-template-columns: 308px minmax(0, 1fr);
  gap: 16px;
  align-items: stretch;
}

.popover-left {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.left-caption {
  font-size: 0.82rem;
  font-weight: 500;
  color: var(--text-color-secondary);
}

.endpoint-card {
  padding: 10px 12px;
  border: 1.5px solid var(--control-border);
  border-radius: var(--radius-md);
  background: var(--input-surface-bg);
  display: grid;
  gap: 6px;
  cursor: pointer;
  transition:
    border-color var(--motion-fast) var(--motion-standard),
    box-shadow var(--motion-fast) var(--motion-standard),
    opacity var(--motion-fast) var(--motion-standard);

  &:hover {
    border-color: color-mix(in oklab, var(--primary-color) 50%, var(--control-border));
  }

  &.active {
    border-color: var(--primary-color);
    box-shadow: 0 0 0 2px color-mix(in oklab, var(--primary-color) 16%, transparent);
  }

  &.is-following {
    opacity: 0.72;
  }
}

.endpoint-label {
  font-size: 0.76rem;
  font-weight: 500;
  color: var(--text-color-secondary);
}

.endpoint-inputs {
  display: flex;
  align-items: center;
  gap: 8px;
}

.native-dt-input {
  min-width: 0;
  padding: 2px 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--settings-input-text);
  color-scheme: inherit;
  font-family: var(--ui-font-sans);
  font-size: 0.88rem;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  cursor: pointer;

  &.date-input {
    flex: 1.25;
  }

  &.time-input {
    flex: 1.05;
  }
}

.follow-now-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
  font-size: 0.84rem;
  color: var(--text-color);
  cursor: pointer;
  user-select: none;

  input[type='checkbox'] {
    width: 16px;
    height: 16px;
    accent-color: var(--primary-color);
    cursor: pointer;
  }
}

.range-error {
  margin: 0;
  font-size: 0.78rem;
  color: var(--danger-color);
}

.popover-actions {
  margin-top: auto;
  padding-top: 6px;
  display: grid;
  grid-template-columns: 0.85fr 1.25fr;
  gap: 10px;
}

.action-btn {
  height: 36px;
  padding: 0 14px;
  border-radius: var(--radius-button);
  font-family: var(--ui-font-sans);
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--motion-fast) var(--motion-standard),
    border-color var(--motion-fast) var(--motion-standard),
    opacity var(--motion-fast) var(--motion-standard),
    transform 100ms ease;

  &:active:not(:disabled) {
    transform: scale(0.98);
  }

  &:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
}

.cancel-btn {
  border: 1px solid var(--control-border);
  background: transparent;
  color: var(--text-color);

  &:hover {
    background: var(--state-hover);
  }
}

.confirm-btn {
  border: 0;
  background: var(--primary-color);
  color: var(--on-primary);

  &:hover:not(:disabled) {
    background: color-mix(in oklab, var(--primary-color) 88%, var(--text-color));
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.popover-right {
  min-width: 0;
  display: flex;
  flex-direction: column;

  .date-calendar {
    flex: 1;
  }
}

@media (max-width: 700px) {
  .time-range-popover {
    max-height: calc(100dvh - 24px);
    overflow-y: auto;
  }

  .popover-body {
    grid-template-columns: 1fr;
  }
}
</style>
