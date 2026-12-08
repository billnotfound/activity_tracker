<template>
  <Teleport to="body">
    <Transition name="media-menu">
      <div v-if="visible" class="media-menu-layer" @pointerdown.self="close">
        <div ref="menuRef" class="media-menu-anchor" :style="positionStyle">
          <div class="media-menu-line"></div>
          <div class="media-menu-panel" role="dialog" :aria-label="t('dashboard.media.openHistoryQuestion')">
            <strong>{{ t('dashboard.media.openHistoryQuestion') }}</strong>
            <span class="media-menu-title">{{ item?.title || item?.appName }}</span>
            <div class="media-menu-actions">
              <button type="button" @click="close"><X :size="16" />{{ t('common.cancel') }}</button>
              <button type="button" class="confirm" @click="confirm"><ArrowRight :size="16" />{{ t('dashboard.media.openHistory') }}</button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { computed, ref } from 'vue'
import { ArrowRight, X } from '@lucide/vue'
import { useI18n } from '../../i18n/index.js'
import { useFloatingMenuDismiss } from '../../composables/useFloatingMenuDismiss.js'

const props = defineProps({
  visible: { type: Boolean, default: false },
  item: { type: Object, default: null },
  x: { type: Number, default: 0 },
  y: { type: Number, default: 0 },
})
const emit = defineEmits(['update:visible', 'confirm'])
const { t } = useI18n()
const menuRef = ref(null)
const positionStyle = computed(() => ({
  left: `${Math.max(10, Math.min(props.x + 10, window.innerWidth - 286))}px`,
  top: `${Math.max(10, Math.min(props.y - 8, window.innerHeight - 150))}px`,
}))

function close() { emit('update:visible', false) }
function confirm() { emit('confirm', props.item); close() }
useFloatingMenuDismiss({
  rootRef: menuRef,
  isVisible: () => props.visible,
  onEscape: close,
  onClose: close,
})
</script>

<style scoped>
.media-menu-layer { position: fixed; inset: 0; z-index: 10000020; pointer-events: none; }
.media-menu-anchor { position: fixed; width: 288px; pointer-events: auto; font-family: inherit; }
.media-menu-line { display: none; }
.media-menu-panel {
  padding: 14px 16px;
  border: var(--flyout-border);
  border-radius: var(--radius-md);
  background-color: var(--flyout-bg);
  background-image: var(--card-acrylic-noise, none);
  background-size: 128px 128px;
  backdrop-filter: var(--flyout-blur);
  color: var(--text-color);
  box-shadow: var(--flyout-shadow);
  display: grid;
  gap: 8px;
  transform-origin: top left;
  animation: mediaPanel 160ms var(--motion-decel) both;
}
.media-menu-panel strong { font-size: 0.9rem; font-weight: 600; }
.media-menu-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-color-secondary); font-size: 0.8rem; }
.media-menu-actions { display: grid; grid-template-columns: 1fr 1.35fr; gap: 8px; margin-top: 4px; }
.media-menu-actions button {
  min-height: 34px;
  padding: 6px 12px;
  border-radius: var(--radius-button);
  border: 1px solid var(--control-border);
  background: var(--control-bg);
  color: var(--text-color);
  font: 500 0.82rem/1 var(--ui-font-sans);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  transition: background-color var(--motion-fast) var(--motion-standard);
}
.media-menu-actions button:hover { background: var(--control-bg-hover); }
.media-menu-actions .confirm {
  border-color: transparent;
  background: var(--primary-color);
  color: var(--on-primary);
}
.media-menu-actions .confirm:hover {
  background: color-mix(in oklab, var(--primary-color) 88%, var(--text-color));
}
@keyframes mediaPanel { from { opacity: 0; transform: translateY(-6px) scale(0.96); } }
.media-menu-leave-active { pointer-events: none; transition: opacity 120ms ease; }
.media-menu-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .media-menu-panel { animation: none; } }
</style>
