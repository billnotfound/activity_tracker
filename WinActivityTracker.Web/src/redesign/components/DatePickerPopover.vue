<template>
  <div class="date-picker-anchor">
    <button
      ref="triggerRef"
      type="button"
      class="date-picker-trigger"
      :class="{ open, dimmed }"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :aria-label="t('datePicker.selectDate')"
      @click="toggle"
    >
      <Calendar :size="15" class="trigger-icon" aria-hidden="true" />
      <span class="trigger-text">{{ formattedDate }}</span>
      <ChevronDown :size="15" class="trigger-chevron" :class="{ open }" aria-hidden="true" />
    </button>

    <Teleport to="body">
      <Transition name="picker-pop">
        <div
          v-if="open"
          ref="popoverRef"
          class="date-picker-popover"
          :style="popoverStyle"
          role="dialog"
          :aria-label="t('datePicker.selectDate')"
        >
          <div class="quick-day-row">
            <button
              type="button"
              class="quick-day-chip"
              :class="{ active: isSelectedToday }"
              @click="pickRelativeDay(0)"
            >
              {{ t('datePicker.today') }}
            </button>
            <button
              type="button"
              class="quick-day-chip"
              :class="{ active: isSelectedYesterday }"
              :disabled="!canPickYesterday"
              @click="pickRelativeDay(-1)"
            >
              {{ t('datePicker.yesterday') }}
            </button>
          </div>
          <DateCalendar
            :range-start="selectedDateObj"
            :range-end="selectedDateObj"
            :min-date="minDate"
            :max-date="maxDateObj"
            :focus-date="selectedDateObj"
            @select="onSelectDate"
          />
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onUnmounted, ref } from 'vue'
import { Calendar, ChevronDown } from '@lucide/vue'
import { useI18n } from '../../i18n/index.js'
import DateCalendar from './DateCalendar.vue'

const props = defineProps({
  modelValue: { type: String, required: true }, // YYYY-MM-DD
  minDate: { type: Date, default: null },
  maxDate: { type: Date, default: null },
  dimmed: { type: Boolean, default: false },
})

const emit = defineEmits(['select'])
const { t } = useI18n()

const triggerRef = ref(null)
const popoverRef = ref(null)
const open = ref(false)
const popoverStyle = ref({})

function parseYmd(ymd) {
  const [y, m, d] = String(ymd || '').split('-').map(Number)
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return new Date()
  return new Date(y, m - 1, d)
}

function sameDay(a, b) {
  return a && b
    && a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate()
}

const selectedDateObj = computed(() => parseYmd(props.modelValue))
const maxDateObj = computed(() => {
  const d = props.maxDate instanceof Date ? props.maxDate : new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
})
const yesterdayObj = computed(() => new Date(
  maxDateObj.value.getFullYear(),
  maxDateObj.value.getMonth(),
  maxDateObj.value.getDate() - 1
))

const isSelectedToday = computed(() => sameDay(selectedDateObj.value, maxDateObj.value))
const isSelectedYesterday = computed(() => sameDay(selectedDateObj.value, yesterdayObj.value))
const canPickYesterday = computed(() => {
  if (!(props.minDate instanceof Date)) return true
  const minFloor = new Date(props.minDate.getFullYear(), props.minDate.getMonth(), props.minDate.getDate())
  return yesterdayObj.value.getTime() >= minFloor.getTime()
})

const formattedDate = computed(() => String(props.modelValue || '').replace(/-/g, '/'))

function updatePosition() {
  const trigger = triggerRef.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  const panelWidth = 316
  const panelHeight = 368
  const spaceBelow = window.innerHeight - rect.bottom - 12
  const openAbove = spaceBelow < panelHeight && rect.top > spaceBelow
  const left = Math.max(12, Math.min(window.innerWidth - panelWidth - 12, rect.right - panelWidth))
  popoverStyle.value = {
    width: `${panelWidth}px`,
    left: `${Math.round(left)}px`,
    transformOrigin: openAbove ? 'bottom right' : 'top right',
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

function onSelectDate(date) {
  emit('select', date)
  close()
}

function pickRelativeDay(offset) {
  const target = offset === 0 ? maxDateObj.value : yesterdayObj.value
  emit('select', target)
  close()
}

onUnmounted(close)
</script>

<style lang="scss" scoped>
.date-picker-anchor {
  display: inline-flex;
  align-items: center;
}

.date-picker-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  padding: 0 13px;
  border: 1px solid var(--control-border);
  border-bottom-color: var(--control-border-bottom);
  border-radius: var(--radius-control);
  background: var(--control-bg);
  color: var(--text-color);
  font-family: var(--ui-font-sans);
  font-size: 0.9rem;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  box-shadow: var(--control-shadow);
  cursor: pointer;
  transition:
    background-color var(--motion-fast) var(--motion-standard),
    border-color var(--motion-fast) var(--motion-standard),
    box-shadow var(--motion-fast) var(--motion-standard),
    opacity var(--motion-fast) var(--motion-standard);

  &:hover {
    background: var(--control-bg-hover);
    border-color: color-mix(in oklab, var(--primary-color) 52%, var(--control-border));
    opacity: 1;
  }

  &.open {
    border-color: var(--primary-color);
    box-shadow: 0 0 0 2px color-mix(in oklab, var(--primary-color) 20%, transparent);
    opacity: 1;
  }

  &.dimmed {
    opacity: 0.72;
  }

  &:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
}

.trigger-icon,
.trigger-chevron {
  color: var(--text-color-secondary);
  flex-shrink: 0;
  transition: transform 180ms var(--motion-standard);
}

.trigger-chevron.open {
  transform: rotate(180deg);
  color: var(--primary-color);
}
</style>

<style lang="scss">
.date-picker-popover {
  position: fixed;
  z-index: 2500;
  padding: 12px;
  border: var(--flyout-border);
  border-radius: var(--radius-lg);
  background-color: var(--flyout-bg);
  background-image: var(--card-acrylic-noise, none);
  background-size: 128px 128px;
  backdrop-filter: var(--flyout-blur);
  box-shadow: var(--flyout-shadow);
  display: grid;
  gap: 10px;
}

.quick-day-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.quick-day-chip {
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-button);
  background: var(--control-bg);
  color: var(--text-color);
  font-family: var(--ui-font-sans);
  font-size: 0.82rem;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color var(--motion-fast) var(--motion-standard),
    border-color var(--motion-fast) var(--motion-standard),
    color var(--motion-fast) var(--motion-standard);

  &:hover:not(:disabled) {
    background: var(--state-hover);
    border-color: color-mix(in oklab, var(--primary-color) 52%, var(--control-border));
  }

  &.active {
    border-color: var(--primary-color);
    background: var(--primary-container);
    color: var(--on-primary-container);
    font-weight: 600;
  }

  &:disabled {
    opacity: 0.36;
    cursor: not-allowed;
  }
}

.picker-pop-enter-active,
.picker-pop-leave-active {
  transition: opacity 150ms ease-out, transform 180ms cubic-bezier(0.2, 0, 0, 1);
}

.picker-pop-enter-from,
.picker-pop-leave-to {
  opacity: 0;
  transform: scale(0.96) translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
  .picker-pop-enter-active,
  .picker-pop-leave-active {
    transition: opacity 90ms ease;
  }

  .picker-pop-enter-from,
  .picker-pop-leave-to {
    transform: none;
  }
}
</style>
