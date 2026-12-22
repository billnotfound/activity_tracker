<template>
  <div ref="rootRef" class="ui-select" :class="[`size-${size}`, { open, disabled, block }]">
    <button
      :id="id || undefined"
      ref="triggerRef"
      type="button"
      class="ui-select-trigger"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-controls="listboxId"
      :aria-activedescendant="open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined"
      :aria-label="ariaLabel || undefined"
      :data-value="String(modelValue ?? '')"
      :disabled="disabled"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <span class="ui-select-trigger-main">
        <span v-if="$slots.leading || selectedOption?.icon" class="ui-select-leading" aria-hidden="true">
          <slot name="leading">
            <component :is="selectedOption.icon" :size="leadingIconSize" />
          </slot>
        </span>
        <span class="ui-select-text">
          <span class="ui-select-label" :class="{ placeholder: !selectedOption }">
            {{ selectedOption ? selectedOption.label : placeholder }}
          </span>
          <small v-if="$slots['trigger-sub'] || triggerSublabel" class="ui-select-sub">
            <slot name="trigger-sub">{{ triggerSublabel }}</slot>
          </small>
        </span>
      </span>
      <ChevronDown :size="15" class="ui-select-chevron" :class="{ open }" aria-hidden="true" />
    </button>

    <Teleport to="body">
      <Transition name="ui-select-pop">
        <div
          v-if="open"
          :id="listboxId"
          ref="menuRef"
          class="ui-select-menu"
          :class="[`size-${size}`, { 'open-above': openAbove }]"
          :style="menuStyle"
          role="listbox"
          :aria-label="ariaLabel || undefined"
          @mousedown.prevent
        >
          <button
            v-for="(opt, idx) in options"
            :id="`${listboxId}-opt-${idx}`"
            :key="String(opt.value)"
            type="button"
            role="option"
            class="ui-select-option"
            :class="{
              selected: isSelected(opt.value),
              highlighted: idx === activeIndex,
              disabled: opt.disabled,
            }"
            :aria-selected="isSelected(opt.value)"
            :disabled="opt.disabled"
            @pointerenter="!opt.disabled && (activeIndex = idx)"
            @click="selectOption(opt, $event)"
          >
            <span v-if="opt.icon" class="ui-select-option-icon" aria-hidden="true">
              <component :is="opt.icon" :size="16" />
            </span>
            <span class="ui-select-option-text">
              <span class="ui-select-option-label">{{ opt.label }}</span>
              <small v-if="opt.sublabel" class="ui-select-option-sub">{{ opt.sublabel }}</small>
            </span>
            <Check v-if="isSelected(opt.value)" :size="15" class="ui-select-check" aria-hidden="true" />
          </button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onUnmounted, ref, useId, watch } from 'vue'
import { Check, ChevronDown } from '@lucide/vue'

const props = defineProps({
  modelValue: { type: [String, Number, Boolean], default: '' },
  options: { type: Array, default: () => [] },
  id: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  triggerSublabel: { type: String, default: '' },
  size: { type: String, default: 'md' }, // 'sm' | 'md' | 'lg'
  disabled: { type: Boolean, default: false },
  block: { type: Boolean, default: false },
  minMenuWidth: { type: Number, default: 0 },
})

const emit = defineEmits(['update:modelValue', 'change'])

const listboxId = `ui-select-${useId()}`
const rootRef = ref(null)
const triggerRef = ref(null)
const menuRef = ref(null)
const open = ref(false)
const openAbove = ref(false)
const menuStyle = ref({})
const activeIndex = ref(-1)

const leadingIconSize = computed(() => (props.size === 'lg' ? 18 : props.size === 'sm' ? 14 : 16))

const selectedOption = computed(() =>
  props.options.find(opt => opt.value === props.modelValue) || null
)

function isSelected(val) {
  return val === props.modelValue
}

function findEnabledIndex(startIndex, delta) {
  const list = props.options
  if (!list.length) return -1
  let i = startIndex
  for (let step = 0; step < list.length; step++) {
    i = (i + delta + list.length) % list.length
    if (!list[i]?.disabled) return i
  }
  return -1
}

function updatePosition() {
  const trigger = triggerRef.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const gap = 6
  const margin = 10
  const maxAllowed = 312
  const spaceBelow = vh - rect.bottom - margin - gap
  const spaceAbove = rect.top - margin - gap
  const measuredHeight = menuRef.value?.scrollHeight || Math.min(maxAllowed, props.options.length * 40 + 14)
  const shouldFlip = spaceBelow < Math.min(measuredHeight, 220) && spaceAbove > spaceBelow
  openAbove.value = shouldFlip

  const availHeight = Math.max(120, Math.min(maxAllowed, shouldFlip ? spaceAbove : spaceBelow))
  const width = Math.min(vw - margin * 2, Math.max(rect.width, props.minMenuWidth || 0))
  let left = rect.left
  if (left + width > vw - margin) left = Math.max(margin, vw - margin - width)
  if (left < margin) left = margin

  menuStyle.value = {
    minWidth: `${Math.round(width)}px`,
    maxWidth: `${Math.round(vw - margin * 2)}px`,
    maxHeight: `${Math.round(availHeight)}px`,
    left: `${Math.round(left)}px`,
    ...(shouldFlip
      ? { bottom: `${Math.round(vh - rect.top + gap)}px`, transformOrigin: 'bottom left' }
      : { top: `${Math.round(rect.bottom + gap)}px`, transformOrigin: 'top left' }),
  }
}

function scrollActiveIntoView() {
  if (!menuRef.value || activeIndex.value < 0) return
  const optionEl = menuRef.value.querySelector(`#${CSS.escape(`${listboxId}-opt-${activeIndex.value}`)}`)
  optionEl?.scrollIntoView({ block: 'nearest' })
}

function onOutsidePointerDown(event) {
  if (!open.value) return
  const target = event?.target
  if (target instanceof Node && (triggerRef.value?.contains(target) || menuRef.value?.contains(target))) return
  close()
}

function onGlobalKeydown(event) {
  if (!open.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
    close()
    triggerRef.value?.focus()
  }
}

function onViewportChange(event) {
  if (!open.value) return
  const target = event?.target
  if (target instanceof Node && menuRef.value?.contains(target)) return
  updatePosition()
}

async function openMenu() {
  if (props.disabled || open.value) return
  const currentIdx = props.options.findIndex(opt => opt.value === props.modelValue && !opt.disabled)
  activeIndex.value = currentIdx >= 0 ? currentIdx : findEnabledIndex(-1, 1)
  open.value = true
  updatePosition()
  window.addEventListener('pointerdown', onOutsidePointerDown, true)
  window.addEventListener('keydown', onGlobalKeydown, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
  await nextTick()
  updatePosition()
  scrollActiveIntoView()
}

function close() {
  if (!open.value) return
  open.value = false
  window.removeEventListener('pointerdown', onOutsidePointerDown, true)
  window.removeEventListener('keydown', onGlobalKeydown, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
}

function toggle() {
  if (open.value) close()
  else openMenu()
}

function selectOption(opt, event = null) {
  if (!opt || opt.disabled) return
  const changed = opt.value !== props.modelValue
  const originEvent = event || triggerRef.value
  emit('update:modelValue', opt.value)
  if (changed) emit('change', opt.value, originEvent)
  close()
  triggerRef.value?.focus()
}

function onTriggerKeydown(event) {
  if (props.disabled) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    if (!open.value) {
      openMenu()
    } else {
      activeIndex.value = findEnabledIndex(activeIndex.value, 1)
      nextTick(scrollActiveIntoView)
    }
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    if (!open.value) {
      openMenu()
    } else {
      activeIndex.value = findEnabledIndex(activeIndex.value < 0 ? 0 : activeIndex.value, -1)
      nextTick(scrollActiveIntoView)
    }
    return
  }
  if (event.key === 'Home' && open.value) {
    event.preventDefault()
    activeIndex.value = findEnabledIndex(-1, 1)
    nextTick(scrollActiveIntoView)
    return
  }
  if (event.key === 'End' && open.value) {
    event.preventDefault()
    activeIndex.value = findEnabledIndex(0, -1)
    nextTick(scrollActiveIntoView)
    return
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    if (!open.value) {
      openMenu()
    } else if (activeIndex.value >= 0 && props.options[activeIndex.value]) {
      selectOption(props.options[activeIndex.value])
    } else {
      close()
    }
    return
  }
  if (event.key === 'Tab' && open.value) {
    close()
  }
}

watch(() => props.disabled, (isDisabled) => {
  if (isDisabled) close()
})

onUnmounted(close)
</script>

<style lang="scss" scoped>
.ui-select {
  display: inline-flex;
  position: relative;
  min-width: 0;
  max-width: 100%;

  &.block {
    display: flex;
    width: 100%;
  }
}

.ui-select-trigger {
  width: 100%;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border: var(--frame-width, 1px) solid var(--control-border, var(--line, var(--border-color)));
  border-bottom-color: var(--control-border-bottom, var(--line, var(--border-color)));
  border-radius: var(--radius-control, 0px);
  background: color-mix(in srgb, var(--settings-input-bg, var(--surface-card)) var(--surface-control-alpha, 100%), transparent);
  color: var(--settings-input-text, var(--text-color));
  font-family: var(--ui-font-sans, inherit);
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  box-shadow: var(--control-shadow, none);
  transition:
    background-color var(--motion-fast, 150ms) var(--motion-standard, ease),
    border-color var(--motion-fast, 150ms) var(--motion-standard, ease),
    box-shadow var(--motion-fast, 150ms) var(--motion-standard, ease),
    border-radius var(--motion-normal, 220ms) var(--motion-standard, ease);

  &:hover:not(:disabled) {
    background: var(--control-bg-hover, var(--surface-100));
    border-color: color-mix(in srgb, var(--primary-color) 55%, var(--control-border, var(--line, var(--border-color))));
  }

  &:focus-visible {
    outline: 2px solid var(--focus-ring, var(--primary-color));
    outline-offset: 2px;
  }

  &:disabled {
    opacity: 0.48;
    cursor: not-allowed;
  }
}

.ui-select.size-sm .ui-select-trigger {
  min-height: 34px;
  padding: 5px 10px 5px 11px;
  font-size: 0.84rem;
}

.ui-select.size-md .ui-select-trigger {
  min-height: 38px;
  padding: 7px 11px 7px 12px;
  font-size: 0.9rem;
}

.ui-select.size-lg .ui-select-trigger {
  min-height: 54px;
  padding: 8px 13px 8px 14px;
  font-size: 0.92rem;
  border-radius: var(--radius-md);
}

.ui-select.open .ui-select-trigger {
  border-color: var(--primary-color);
  background: var(--input-surface-bg, color-mix(in srgb, var(--settings-input-bg, var(--surface-card)) var(--surface-control-alpha, 100%), transparent));
}

.ui-select-trigger-main {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex: 1;
}

.ui-select-leading {
  display: inline-grid;
  place-items: center;
  flex: 0 0 auto;
  color: var(--text-color);
}

.ui-select-text {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 2px 7px;
  min-width: 0;
  flex: 1;
}

.ui-select-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &.placeholder {
    color: var(--settings-input-placeholder);
    font-weight: 400;
  }
}

.ui-select-sub {
  font-size: 0.78rem;
  font-weight: 400;
  color: var(--text-color-secondary);
  white-space: nowrap;
}

.ui-select-chevron {
  flex: 0 0 auto;
  color: var(--text-color-secondary);
  transition: transform 180ms var(--motion-decel), color var(--motion-fast) var(--motion-standard);

  &.open {
    transform: rotate(180deg);
    color: var(--primary-color);
  }
}
</style>

<style lang="scss">
html[data-ui-style='fluent'] .ui-select.open .ui-select-trigger {
  box-shadow: inset 0 -2px 0 0 var(--primary-color);
}

html[data-ui-style='md3'] .ui-select.open .ui-select-trigger {
  box-shadow: 0 0 0 1px var(--primary-color);
}

.ui-select-menu {
  position: fixed;
  z-index: 3600;
  padding: 5px;
  border: var(--flyout-border, var(--frame-width, 2px) solid var(--line-strong, var(--border-color)));
  border-radius: var(--radius-md, 0px);
  background-color: var(--flyout-bg, color-mix(in srgb, var(--surface-card) var(--surface-flyout-alpha, 100%), transparent));
  background-image: var(--card-acrylic-noise, none);
  background-size: 128px 128px;
  backdrop-filter: var(--flyout-blur, var(--surface-flyout-blur, none));
  color: var(--text-color);
  box-shadow: var(--flyout-shadow, 4px 4px 0 color-mix(in srgb, var(--primary-color) 65%, transparent));
  overflow-y: auto;
  overscroll-behavior: contain;
  display: grid;
  gap: 2px;
  font-family: var(--ui-font-sans, inherit);
}

.ui-select-option {
  position: relative;
  width: 100%;
  min-height: 36px;
  padding: 7px 11px;
  border: 0;
  border-radius: var(--radius-sm, 0px);
  background: transparent;
  color: var(--text-color);
  font-family: inherit;
  font-size: 0.88rem;
  font-weight: 400;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 9px;
  transition:
    background-color var(--motion-fast, 150ms) var(--motion-standard, ease),
    color var(--motion-fast, 150ms) var(--motion-standard, ease);

  &.highlighted:not(:disabled),
  &:hover:not(:disabled) {
    background: var(--state-hover, var(--surface-100));
  }

  &.selected {
    background: var(--container-primary-bg, color-mix(in srgb, var(--primary-color) 16%, transparent));
    color: var(--on-primary-container, var(--text-color));
    font-weight: 600;

    .ui-select-option-icon {
      color: var(--on-primary-container, var(--primary-color));
    }

    .ui-select-option-sub {
      color: inherit;
      opacity: 0.8;
    }
  }

  &.disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }
}

.ui-select-menu.size-sm .ui-select-option {
  min-height: 32px;
  padding: 6px 10px;
  font-size: 0.84rem;
}

.ui-select-menu.size-lg .ui-select-option {
  min-height: 40px;
  padding: 8px 12px;
  font-size: 0.9rem;
}

// Fluent 2 left vertical accent indicator pill on the selected item
html[data-ui-style='fluent'] .ui-select-option {
  padding-inline-start: 14px;

  &.selected {
    background: color-mix(in oklab, var(--container-primary-bg) 78%, var(--state-hover));

    &::before {
      content: '';
      position: absolute;
      inset-inline-start: 4px;
      top: 50%;
      width: 3px;
      height: 16px;
      transform: translateY(-50%);
      border-radius: 999px;
      background: var(--primary-color);
    }
  }
}

.ui-select-option-icon {
  flex: 0 0 auto;
  display: inline-grid;
  place-items: center;
  color: var(--text-color-secondary);
}

.ui-select-option-text {
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 2px 8px;
  min-width: 0;
  flex: 1;
}

.ui-select-option-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-select-option-sub {
  font-size: 0.76rem;
  font-weight: 400;
  color: var(--text-color-secondary);
  white-space: nowrap;
}

.ui-select-check {
  flex: 0 0 auto;
  margin-inline-start: auto;
  color: var(--primary-color);
}

.ui-select-pop-enter-active,
.ui-select-pop-leave-active {
  transition: opacity 140ms ease-out, transform 170ms cubic-bezier(0.2, 0, 0, 1);
}

.ui-select-pop-enter-from,
.ui-select-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}

.ui-select-menu.open-above.ui-select-pop-enter-from,
.ui-select-menu.open-above.ui-select-pop-leave-to {
  transform: translateY(4px) scale(0.98);
}

@media (prefers-reduced-motion: reduce) {
  .ui-select-pop-enter-active,
  .ui-select-pop-leave-active {
    transition: opacity 80ms ease;
  }

  .ui-select-pop-enter-from,
  .ui-select-pop-leave-to,
  .ui-select-menu.open-above.ui-select-pop-enter-from,
  .ui-select-menu.open-above.ui-select-pop-leave-to {
    transform: none;
  }
}
</style>
