<!--
  Shared Custom Background & Surface/Element Transparency controls.
  Used in Settings -> Appearance across Classic, Fluent 2, and Material 3.
  Supports single shared wallpaper or separate Light/Dark wallpapers plus
  AOSP Material You multi-seed color orb selection.
-->
<template>
  <section class="wallpaper-settings">
    <div class="ws-block">
      <div class="ws-header">
        <div>
          <h3 class="section-title ws-title">{{ t('settings.appearance.customBg.title') }}</h3>
          <p class="ws-help">{{ t('settings.appearance.customBg.help') }}</p>
        </div>
        <div class="ws-actions">
          <input
            ref="fileInputRef"
            type="file"
            accept="image/*"
            class="ws-file-input"
            @change="onFileSelected"
          />
          <button
            type="button"
            class="ws-btn primary"
            :disabled="uploading"
            @click="triggerFilePicker"
          >
            <ImagePlus :size="16" aria-hidden="true" />
            <span>{{ editedSlot.hasWallpaper ? t('settings.appearance.customBg.replace') : t('settings.appearance.customBg.choose') }}</span>
          </button>
          <button
            type="button"
            class="ws-btn"
            :disabled="uploading"
            @click="onUseDesktopWallpaper"
          >
            <Monitor :size="15" aria-hidden="true" />
            <span>{{ t('settings.appearance.customBg.useDesktop') }}</span>
          </button>
          <button
            v-if="editedSlot.hasWallpaper"
            type="button"
            class="ws-btn"
            @click="onClearWallpaper"
          >
            <Trash2 :size="15" aria-hidden="true" />
            <span>{{ t('settings.appearance.customBg.clear') }}</span>
          </button>
        </div>
      </div>

      <!-- Separate Light/Dark wallpapers mode toggle -->
      <div class="ws-mode-bar">
        <label class="ws-sync-row">
          <button
            type="button"
            data-testid="separate-wallpapers-toggle"
            class="icon-toggle"
            :class="{ on: separateWallpapers }"
            :aria-pressed="separateWallpapers"
            :title="separateWallpapers ? t('common.enabled') : t('common.disabled')"
            @click="setSeparateWallpapers(!separateWallpapers)"
          >
            <Check v-if="separateWallpapers" :size="16" />
            <X v-else :size="16" />
          </button>
          <span class="ws-sync-text">
            <strong>{{ t('settings.appearance.customBg.separateModes') }}</strong>
            <small>{{ t('settings.appearance.customBg.separateModesHelp') }}</small>
          </span>
        </label>

        <div
          v-if="separateWallpapers"
          class="ws-slot-tabs"
          role="tablist"
          :aria-label="t('settings.appearance.customBg.separateModes')"
        >
          <button
            type="button"
            role="tab"
            data-testid="wallpaper-slot-light"
            class="ws-slot-tab"
            :class="{ active: selectedSlotTab === 'light' }"
            :aria-selected="selectedSlotTab === 'light'"
            @click="selectedSlotTab = 'light'"
          >
            <Sun :size="14" aria-hidden="true" />
            <span>{{ t('settings.appearance.customBg.slotLight') }}</span>
            <span class="ws-slot-dot" :class="{ filled: lightSlot.hasWallpaper }" aria-hidden="true"></span>
            <span v-if="!isDark" class="ws-slot-badge">{{ t('settings.appearance.mode.activeNow') }}</span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="wallpaper-slot-dark"
            class="ws-slot-tab"
            :class="{ active: selectedSlotTab === 'dark' }"
            :aria-selected="selectedSlotTab === 'dark'"
            @click="selectedSlotTab = 'dark'"
          >
            <Moon :size="14" aria-hidden="true" />
            <span>{{ t('settings.appearance.customBg.slotDark') }}</span>
            <span class="ws-slot-dot" :class="{ filled: darkSlot.hasWallpaper }" aria-hidden="true"></span>
            <span v-if="isDark" class="ws-slot-badge">{{ t('settings.appearance.mode.activeNow') }}</span>
          </button>
        </div>
      </div>

      <p v-if="uploadError" class="ws-error" role="alert">
        {{ t(`settings.appearance.customBg.error.${uploadError}`) }}
      </p>

      <div v-if="separateWallpapers && !editedSlot.hasWallpaper" class="ws-empty-slot">
        <span>
          {{ selectedSlotTab === 'dark'
            ? t('settings.appearance.customBg.emptySlotDark')
            : t('settings.appearance.customBg.emptySlotLight') }}
        </span>
      </div>

      <div v-if="editedSlot.hasWallpaper && editedSlot.url" class="ws-preview-card">
        <div class="ws-thumb-wrap">
          <img :src="editedSlot.url" :alt="editedSlot.wallpaperName" class="ws-thumb" />
        </div>
        <div class="ws-preview-meta">
          <div class="ws-file-line">
            <strong class="ws-filename" :title="editedSlot.wallpaperName">{{ editedSlot.wallpaperName }}</strong>
            <span v-if="editedSlot.sourceKind === 'workerw-live'" class="ws-source-pill">
              {{ t('settings.appearance.customBg.liveSnapshotBadge') }}
            </span>
          </div>

          <!-- AOSP Material You multi-seed circular color orbs -->
          <div v-if="editedSlot.candidates.length" class="ws-aosp-orbs">
            <span class="ws-swatch-label">{{ t('settings.appearance.customBg.extractedColors') }}</span>
            <div class="ws-orb-row" role="radiogroup" :aria-label="t('settings.appearance.customBg.extractedColors')">
              <button
                v-for="(cand, idx) in editedSlot.candidates"
                :key="cand.id || idx"
                type="button"
                role="radio"
                class="ws-aosp-orb-btn"
                :class="{ active: editedSlot.selectedSeedIndex === idx }"
                :aria-checked="editedSlot.selectedSeedIndex === idx"
                :title="candidateTooltip(cand, idx)"
                @click="onSelectSeed(idx)"
              >
                <ThemeOrb
                  :colors="candidateOrbColors(cand)"
                  :selected="editedSlot.selectedSeedIndex === idx"
                  class="ws-mini-orb"
                />
              </button>
            </div>
          </div>

          <div class="ws-wallpaper-sliders">
            <label class="ws-slider-row">
              <span class="ws-slider-label">{{ t('settings.appearance.customBg.blur') }}</span>
              <input
                type="range"
                min="0"
                max="30"
                step="1"
                :value="blurDraft"
                :style="{ '--control-value': blurDraft, '--attr-min': 0, '--attr-max': 30 }"
                class="ws-range"
                @pointerdown="beginDrag"
                @input="onBlurInput"
                @change="onBlurCommit"
              />
              <span class="ws-slider-val">{{ Math.round(blurDraft) }}px</span>
            </label>
            <label
              v-if="!separateWallpapers || selectedSlotTab === 'light'"
              class="ws-slider-row"
              :class="{ 'is-active-pol': !isDark }"
            >
              <span class="ws-slider-label">
                <Sun :size="13" aria-hidden="true" />
                <span>{{ t('settings.appearance.customBg.dimLight') }}</span>
              </span>
              <input
                data-testid="wallpaper-dim-light"
                type="range"
                min="0"
                max="75"
                step="1"
                :value="dimLightDraft"
                :style="{ '--control-value': dimLightDraft, '--attr-min': 0, '--attr-max': 75 }"
                class="ws-range"
                @pointerdown="beginDrag"
                @input="onDimInput('light', $event)"
                @change="onDimCommit('light', $event)"
              />
              <span class="ws-slider-val">{{ Math.round(dimLightDraft) }}%</span>
            </label>
            <label
              v-if="!separateWallpapers || selectedSlotTab === 'dark'"
              class="ws-slider-row"
              :class="{ 'is-active-pol': isDark }"
            >
              <span class="ws-slider-label">
                <Moon :size="13" aria-hidden="true" />
                <span>{{ t('settings.appearance.customBg.dimDark') }}</span>
              </span>
              <input
                data-testid="wallpaper-dim-dark"
                type="range"
                min="0"
                max="75"
                step="1"
                :value="dimDarkDraft"
                :style="{ '--control-value': dimDarkDraft, '--attr-min': 0, '--attr-max': 75 }"
                class="ws-range"
                @pointerdown="beginDrag"
                @input="onDimInput('dark', $event)"
                @change="onDimCommit('dark', $event)"
              />
              <span class="ws-slider-val">{{ Math.round(dimDarkDraft) }}%</span>
            </label>
          </div>
          <label
            v-if="editedSlot.sourceKind === 'desktop' || editedSlot.sourceKind === 'workerw-live'"
            class="ws-sync-row"
          >
            <button
              type="button"
              data-testid="live-desktop-sync-toggle"
              class="icon-toggle"
              :class="{ on: editedSlot.liveDesktopSync }"
              :aria-pressed="editedSlot.liveDesktopSync"
              :title="editedSlot.liveDesktopSync ? t('common.enabled') : t('common.disabled')"
              @click="setLiveDesktopSync(!editedSlot.liveDesktopSync, editingSlotKey)"
            >
              <Check v-if="editedSlot.liveDesktopSync" :size="16" />
              <X v-else :size="16" />
            </button>
            <span class="ws-sync-text">
              <span class="ws-sync-title-row">
                <strong>{{ t('settings.appearance.customBg.liveSync') }}</strong>
                <span
                  v-if="editedSlot.liveDesktopSync && editingSlotKey === activeSlotKey && liveSyncPillText"
                  data-testid="live-sync-status-pill"
                  class="ws-live-pill"
                  :class="liveSyncState.status"
                >{{ liveSyncPillText }}</span>
              </span>
              <small>{{ t('settings.appearance.customBg.liveSyncHelp') }}</small>
            </span>
          </label>
          <label class="ws-sync-row">
            <button
              type="button"
              data-testid="desktop-window-sync-toggle"
              class="icon-toggle"
              :class="{ on: desktopWindowSync }"
              :aria-pressed="desktopWindowSync"
              :title="desktopWindowSync ? t('common.enabled') : t('common.disabled')"
              @click="setDesktopWindowSync(!desktopWindowSync)"
            >
              <Check v-if="desktopWindowSync" :size="16" />
              <X v-else :size="16" />
            </button>
            <span class="ws-sync-text">
              <strong>{{ t('settings.appearance.customBg.windowSync') }}</strong>
              <small>{{ t('settings.appearance.customBg.windowSyncHelp') }}</small>
              <span
                v-if="desktopWindowSync && inferredLayoutLabel"
                data-testid="inferred-layout-badge"
                class="ws-inferred-badge"
              >{{ inferredLayoutLabel }}</span>
            </span>
          </label>
        </div>
      </div>
    </div>

    <div class="ws-block ws-transparency-grid">
      <div class="ws-slider-card">
        <div class="ws-slider-head">
          <label for="surface-transparency-slider">{{ t('settings.appearance.transparency.surface') }}</label>
          <span class="ws-slider-val">{{ Math.round(surfaceDraft) }}%</span>
        </div>
        <input
          id="surface-transparency-slider"
          data-testid="surface-transparency-slider"
          type="range"
          min="0"
          max="100"
          step="1"
          :value="surfaceDraft"
          :style="{ '--control-value': surfaceDraft, '--attr-min': 0, '--attr-max': 100 }"
          class="ws-range"
          @pointerdown="beginDrag"
          @input="onSurfaceInput"
          @change="onSurfaceCommit"
        />
        <span class="ws-slider-hint">{{ t('settings.appearance.transparency.surfaceHelp') }}</span>
      </div>

      <div class="ws-slider-card">
        <div class="ws-slider-head">
          <label for="element-transparency-slider">{{ t('settings.appearance.transparency.element') }}</label>
          <span class="ws-slider-val">{{ Math.round(elementDraft) }}%</span>
        </div>
        <input
          id="element-transparency-slider"
          data-testid="element-transparency-slider"
          type="range"
          min="0"
          max="100"
          step="1"
          :value="elementDraft"
          :style="{ '--control-value': elementDraft, '--attr-min': 0, '--attr-max': 100 }"
          class="ws-range"
          @pointerdown="beginDrag"
          @input="onElementInput"
          @change="onElementCommit"
        />
        <span class="ws-slider-hint">{{ t('settings.appearance.transparency.elementHelp') }}</span>
      </div>

      <div class="ws-slider-card">
        <div class="ws-slider-head">
          <label for="acrylic-transparency-slider">{{ t('settings.appearance.transparency.acrylic') }}</label>
          <span class="ws-slider-val">{{ Math.round(acrylicDraft) }}%</span>
        </div>
        <input
          id="acrylic-transparency-slider"
          data-testid="acrylic-transparency-slider"
          type="range"
          min="0"
          max="100"
          step="1"
          :value="acrylicDraft"
          :style="{ '--control-value': acrylicDraft, '--attr-min': 0, '--attr-max': 100 }"
          class="ws-range"
          @pointerdown="beginDrag"
          @input="onAcrylicInput"
          @change="onAcrylicCommit"
        />
        <span class="ws-slider-hint">{{ t('settings.appearance.transparency.acrylicHelp') }}</span>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ImagePlus, Monitor, Moon, Sun, Trash2, X } from '@lucide/vue'
import { useI18n } from '../i18n/index.js'
import { useBackground } from '../composables/useBackground.js'
import ThemeOrb from '../redesign/components/ThemeOrb.vue'

const props = defineProps({
  isDark: { type: Boolean, default: false },
})

const apiBase = inject('apiBase', '')
const { t } = useI18n()
const {
  activeSlotKey,
  separateWallpapers,
  wallpaperBlur,
  wallpaperDimLight,
  wallpaperDimDark,
  surfaceTransparency,
  elementTransparency,
  acrylicTransparency,
  desktopWindowSync,
  inferredWindowLayout,
  liveSyncState,
  uploading,
  uploadError,
  getSlotState,
  loadWallpaperBlob,
  uploadWallpaper,
  useDesktopWallpaper,
  clearWallpaper,
  setSeparateWallpapers,
  setSelectedSeedIndex,
  requestApplyWallpaperColor,
  setMd3UseWallpaperColor,
  setLiveDesktopSync,
  previewSurfaceTransparency,
  setSurfaceTransparency,
  previewElementTransparency,
  setElementTransparency,
  previewAcrylicTransparency,
  setAcrylicTransparency,
  previewWallpaperBlur,
  setWallpaperBlur,
  previewWallpaperDim,
  setWallpaperDim,
  setDesktopWindowSync,
} = useBackground()

const selectedSlotTab = ref(props.isDark ? 'dark' : 'light')
watch(() => props.isDark, (dark) => {
  selectedSlotTab.value = dark ? 'dark' : 'light'
})

const editingSlotKey = computed(() => (separateWallpapers.value ? selectedSlotTab.value : 'shared'))
const lightSlot = computed(() => getSlotState('light'))
const darkSlot = computed(() => getSlotState('dark'))
const editedSlot = computed(() => getSlotState(editingSlotKey.value))

const previewIsDark = computed(() => (
  separateWallpapers.value ? selectedSlotTab.value === 'dark' : props.isDark
))

const fileInputRef = ref(null)
const surfaceDraft = ref(surfaceTransparency.value)
const elementDraft = ref(elementTransparency.value)
const acrylicDraft = ref(acrylicTransparency.value)
const blurDraft = ref(wallpaperBlur.value)
const dimLightDraft = ref(wallpaperDimLight.value)
const dimDarkDraft = ref(wallpaperDimDark.value)
let dragging = false

watch(surfaceTransparency, (v) => { if (!dragging) surfaceDraft.value = v })
watch(elementTransparency, (v) => { if (!dragging) elementDraft.value = v })
watch(acrylicTransparency, (v) => { if (!dragging) acrylicDraft.value = v })
watch(wallpaperBlur, (v) => { if (!dragging) blurDraft.value = v })
watch(wallpaperDimLight, (v) => { if (!dragging) dimLightDraft.value = v })
watch(wallpaperDimDark, (v) => { if (!dragging) dimDarkDraft.value = v })

const liveSyncPillText = computed(() => {
  const st = liveSyncState.status
  if (st === 'streaming') {
    return liveSyncState.fps > 0
      ? t('settings.appearance.customBg.liveStatusFps', { fps: liveSyncState.fps })
      : t('settings.appearance.customBg.liveStatusStreaming')
  }
  if (st === 'static') return t('settings.appearance.customBg.liveStatusStatic')
  if (st === 'paused-idle') return t('settings.appearance.customBg.liveStatusPausedIdle')
  if (st === 'paused-hidden') return t('settings.appearance.customBg.liveStatusPausedHidden')
  if (st === 'connecting') return t('settings.appearance.customBg.liveStatusConnecting')
  return ''
})

const inferredLayoutLabel = computed(() => {
  const info = inferredWindowLayout.value
  if (!info) return ''
  const layoutName = t(`settings.appearance.customBg.layout.${info.layout || 'standard'}`)
  if (info.layout === 'fullscreen') {
    return t('settings.appearance.customBg.layoutSummaryFullscreen', { layout: layoutName })
  }
  return t('settings.appearance.customBg.layoutSummary', {
    layout: layoutName,
    left: Math.round(info.chromeLeft || 0),
    top: Math.round(info.chromeTop || 0),
  })
})

function candidateOrbColors(candidate) {
  if (!candidate) return ['#6750A4', '#625B71', '#7D5260']
  return previewIsDark.value
    ? (candidate.orbDark || candidate.darkSwatches || ['#D0BCFF', '#CCC2DC', '#EFB8C8'])
    : (candidate.orbLight || candidate.swatches || ['#6750A4', '#625B71', '#7D5260'])
}

function candidateTooltip(candidate, idx) {
  const variantKey = `settings.appearance.aosp.variant.${candidate?.variant || 'tonalSpot'}`
  const variantLabel = t(variantKey)
  return `${t('settings.appearance.aosp.option', { n: idx + 1 })} · ${variantLabel}`
}

function onSelectSeed(idx) {
  setSelectedSeedIndex(idx, editingSlotKey.value)
  setMd3UseWallpaperColor(true)
  requestApplyWallpaperColor(editingSlotKey.value)
}

function endDrag() {
  if (!dragging) return
  dragging = false
  delete document.documentElement.dataset.draggingOpacity
  window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag)
}

function beginDrag() {
  if (dragging) return
  dragging = true
  document.documentElement.dataset.draggingOpacity = '1'
  window.addEventListener('pointerup', endDrag, { once: true })
  window.addEventListener('pointercancel', endDrag, { once: true })
}

function onSurfaceInput(e) {
  const val = Number(e.target.value)
  surfaceDraft.value = val
  previewSurfaceTransparency(val)
}
function onSurfaceCommit(e) {
  const val = Math.round(Number(e.target.value))
  surfaceDraft.value = val
  setSurfaceTransparency(val)
  endDrag()
}

function onElementInput(e) {
  const val = Number(e.target.value)
  elementDraft.value = val
  previewElementTransparency(val)
}
function onElementCommit(e) {
  const val = Math.round(Number(e.target.value))
  elementDraft.value = val
  setElementTransparency(val)
  endDrag()
}

function onAcrylicInput(e) {
  const val = Number(e.target.value)
  acrylicDraft.value = val
  previewAcrylicTransparency(val)
}
function onAcrylicCommit(e) {
  const val = Math.round(Number(e.target.value))
  acrylicDraft.value = val
  setAcrylicTransparency(val)
  endDrag()
}

function onBlurInput(e) {
  const val = Number(e.target.value)
  blurDraft.value = val
  previewWallpaperBlur(val)
}
function onBlurCommit(e) {
  const val = Math.round(Number(e.target.value))
  blurDraft.value = val
  setWallpaperBlur(val)
  endDrag()
}

function onDimInput(polarity, e) {
  const val = Number(e.target.value)
  if (polarity === 'dark') dimDarkDraft.value = val
  else dimLightDraft.value = val
  previewWallpaperDim(val, polarity)
}
function onDimCommit(polarity, e) {
  const val = Math.round(Number(e.target.value))
  if (polarity === 'dark') dimDarkDraft.value = val
  else dimLightDraft.value = val
  setWallpaperDim(val, polarity)
  endDrag()
}

function triggerFilePicker() {
  fileInputRef.value?.click()
}

async function onFileSelected(event) {
  const file = event.target.files?.[0]
  if (event.target) event.target.value = ''
  if (!file) return
  await uploadWallpaper(file, editingSlotKey.value)
}

async function onUseDesktopWallpaper() {
  await useDesktopWallpaper(apiBase, editingSlotKey.value)
}

async function onClearWallpaper() {
  await clearWallpaper(editingSlotKey.value)
}

onMounted(() => {
  loadWallpaperBlob()
})

onBeforeUnmount(endDrag)
</script>

<style lang="scss" scoped>
.wallpaper-settings {
  display: grid;
  gap: 16px;
}

.ws-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 16px;
}

.ws-title {
  margin-bottom: 4px;
}

.ws-help {
  font-size: 0.84rem;
  color: var(--text-color-secondary);
  line-height: 1.45;
  margin: 0;
}

.ws-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ws-file-input {
  display: none;
}

.ws-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  padding: 6px 14px;
  border-radius: var(--radius-button, 0px);
  border: var(--frame-width, 1px) solid var(--control-border, var(--line, var(--border-color)));
  background: var(--control-bg, color-mix(in srgb, var(--surface-card) var(--surface-control-alpha, 100%), transparent));
  color: var(--text-color);
  font: 500 0.86rem/1 inherit;
  cursor: pointer;
  transition: background-color 150ms ease, border-color 150ms ease, transform 120ms ease;

  &:hover:not(:disabled) {
    border-color: var(--primary-color);
    background: var(--control-bg-hover, color-mix(in srgb, var(--surface-100) var(--surface-control-alpha, 100%), transparent));
  }

  &.primary {
    background: var(--primary-color);
    border-color: var(--primary-color);
    color: var(--on-primary, #ffffff);
    text-shadow: none;

    &:hover:not(:disabled) {
      filter: brightness(0.95);
    }
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.ws-mode-bar {
  margin-top: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  padding: 10px 12px;
  border-radius: var(--radius-md, 0px);
  border: var(--frame-width, 1px) solid var(--card-border-color, var(--line, var(--border-color)));
  background: color-mix(in srgb, var(--surface-100) var(--surface-control-alpha, 100%), transparent);
}

.ws-slot-tabs {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px;
  border-radius: var(--radius-pill, 0px);
  background: color-mix(in srgb, var(--surface-200) calc(var(--surface-control-alpha, 100%) * 0.72), transparent);
  border: 1px solid var(--card-border-color, var(--border-color));
}

.ws-slot-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 4px 11px;
  border: 0;
  border-radius: var(--radius-pill, 0px);
  background: transparent;
  color: var(--text-color-secondary);
  font: 500 0.82rem/1 inherit;
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease;

  &:hover {
    color: var(--text-color);
  }

  &.active {
    background: color-mix(in srgb, var(--primary-container, var(--surface-card)) var(--surface-container-alpha, 100%), transparent);
    color: var(--on-primary-container, var(--text-color));
    font-weight: 600;
  }
}

.ws-slot-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--surface-400);
  opacity: 0.45;

  &.filled {
    background: var(--primary-color);
    opacity: 1;
  }
}

.ws-slot-badge {
  font-size: 0.68rem;
  padding: 1px 6px;
  border-radius: var(--radius-pill, 0px);
  background: color-mix(in srgb, var(--primary-color) 18%, transparent);
  color: var(--primary-color);
  font-weight: 600;
}

.ws-empty-slot {
  margin-top: 10px;
  padding: 12px 14px;
  border-radius: var(--radius-md, 0px);
  border: 1px dashed var(--card-border-color, var(--border-color));
  color: var(--text-color-secondary);
  font-size: 0.84rem;
}

.ws-error {
  margin: 8px 0 0;
  font-size: 0.84rem;
  color: var(--danger-color);
  font-weight: 500;
}

.ws-preview-card {
  margin-top: 12px;
  display: grid;
  grid-template-columns: 152px minmax(0, 1fr);
  gap: 14px;
  align-items: center;
  padding: 12px;
  border-radius: var(--radius-md, 0px);
  border: var(--frame-width, 1px) solid var(--card-border-color, var(--line, var(--border-color)));
  background: color-mix(in srgb, var(--surface-100) var(--surface-control-alpha, 100%), transparent);
}

.ws-thumb-wrap {
  width: 152px;
  height: 92px;
  border-radius: var(--radius-control, 0px);
  overflow: hidden;
  border: 1px solid var(--card-border-color, var(--border-color));
  background: var(--surface-200);
}

.ws-thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.ws-preview-meta {
  min-width: 0;
  display: grid;
  gap: 8px;
}

.ws-file-line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ws-filename {
  font-size: 0.88rem;
  color: var(--text-color);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ws-source-pill {
  flex: 0 0 auto;
  font-size: 0.72rem;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-pill, 0px);
  background: color-mix(in srgb, var(--primary-container, color-mix(in srgb, var(--primary-color) 16%, transparent)) var(--surface-container-alpha, 100%), transparent);
  color: var(--on-primary-container, var(--text-color));
}

.ws-aosp-orbs {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.ws-orb-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ws-aosp-orb-btn {
  display: inline-grid;
  place-items: center;
  width: 34px;
  height: 34px;
  padding: 2px;
  border-radius: 50%;
  border: 2px solid transparent;
  background: transparent;
  cursor: pointer;
  transition: transform 130ms ease, border-color 150ms ease;

  &:hover {
    transform: scale(1.08);
    border-color: color-mix(in srgb, var(--primary-color) 55%, transparent);
  }

  &.active {
    border-color: var(--primary-color);
  }
}

.ws-mini-orb {
  width: 26px !important;
  height: 26px !important;
  flex-basis: 26px !important;
}

.ws-swatch-label {
  font-size: 0.78rem;
  color: var(--text-color-secondary);
}

.ws-wallpaper-sliders {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 8px 16px;
}

.ws-slider-row {
  display: grid;
  grid-template-columns: auto minmax(90px, 1fr) 44px;
  align-items: center;
  gap: 10px;
}

.ws-slider-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.82rem;
  color: var(--text-color-secondary);
  white-space: nowrap;
}

.ws-slider-row.is-active-pol .ws-slider-label {
  color: var(--text-color);
  font-weight: 600;
}

.ws-inferred-badge {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  margin-top: 3px;
  padding: 2px 8px;
  border-radius: var(--radius-pill, 0px);
  background: color-mix(in srgb, var(--primary-container, color-mix(in srgb, var(--primary-color) 14%, transparent)) var(--surface-container-alpha, 100%), transparent);
  color: var(--on-primary-container, var(--text-color));
  font-family: var(--ui-font-mono, monospace);
  font-size: 0.72rem;
  font-weight: 500;
}

.ws-sync-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 2px;
}

.ws-sync-text {
  display: grid;
  gap: 1px;

  strong {
    font-size: 0.84rem;
    font-weight: 600;
    color: var(--text-color);
  }

  small {
    font-size: 0.76rem;
    color: var(--text-color-secondary);
    line-height: 1.35;
  }
}

.ws-sync-title-row {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.ws-live-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: var(--radius-pill, 0px);
  background: color-mix(in srgb, var(--primary-container, color-mix(in srgb, var(--primary-color) 16%, transparent)) var(--surface-container-alpha, 100%), transparent);
  color: var(--on-primary-container, var(--text-color));
  font-family: var(--ui-font-mono, monospace);
  font-size: 0.7rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;

  &.paused-idle,
  &.paused-hidden {
    background: color-mix(in srgb, var(--surface-300) 70%, transparent);
    color: var(--text-color-secondary);
  }
}

.ws-transparency-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 12px;
}

.ws-slider-card {
  display: grid;
  gap: 6px;
  padding: 12px 14px;
  border-radius: var(--radius-md, 0px);
  border: var(--frame-width, 1px) solid var(--card-border-color, var(--line, var(--border-color)));
  background: color-mix(in srgb, var(--surface-100) var(--surface-control-alpha, 100%), transparent);
}

.ws-slider-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;

  label {
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--text-color);
  }
}

.ws-slider-val {
  font-family: var(--ui-font-mono, monospace);
  font-size: 0.8rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 2px 8px;
  border-radius: var(--radius-pill, 0px);
  background: color-mix(in srgb, var(--primary-container, color-mix(in srgb, var(--primary-color) 16%, transparent)) var(--surface-container-alpha, 100%), transparent);
  color: var(--on-primary-container, var(--text-color));
  text-align: center;
}

.ws-slider-hint {
  font-size: 0.78rem;
  color: var(--text-color-secondary);
  line-height: 1.4;
}

.ws-range {
  --slider-track-size: 6px;
  --slider-thumb-size: 16px;
  --slider-ratio: calc((var(--control-value, 0) - var(--attr-min, 0)) / (var(--attr-max, 100) - var(--attr-min, 0)));
  --slider-progress: calc(var(--slider-thumb-size) / 2 + var(--slider-ratio) * (100% - var(--slider-thumb-size)));

  appearance: none;
  width: 100%;
  height: 24px;
  margin: 0;
  background: transparent;
  cursor: pointer;

  &::-webkit-slider-runnable-track {
    height: var(--slider-track-size);
    border-radius: 999px;
    background: linear-gradient(
      to right,
      var(--primary-color) var(--slider-progress),
      var(--surface-300) var(--slider-progress)
    );
  }

  &::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: var(--slider-thumb-size);
    height: var(--slider-thumb-size);
    margin-top: calc((var(--slider-track-size) - var(--slider-thumb-size)) / 2);
    border-radius: 50%;
    border: 2.5px solid var(--surface-card);
    background: var(--primary-color);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.24);
  }

  &::-moz-range-track {
    height: var(--slider-track-size);
    border-radius: 999px;
    background: var(--surface-300);
  }

  &::-moz-range-progress {
    height: var(--slider-track-size);
    border-radius: 999px;
    background: var(--primary-color);
  }

  &::-moz-range-thumb {
    width: var(--slider-thumb-size);
    height: var(--slider-thumb-size);
    border-radius: 50%;
    border: 2.5px solid var(--surface-card);
    background: var(--primary-color);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.24);
  }
}

@media (max-width: 640px) {
  .ws-preview-card {
    grid-template-columns: 1fr;
  }

  .ws-thumb-wrap {
    width: 100%;
    height: 120px;
  }
}
</style>
