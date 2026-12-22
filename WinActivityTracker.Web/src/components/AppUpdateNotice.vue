<!--
  Self-explanatory auto-update prompt and Settings version card.
  Adapts cleanly to Classic Memphis, Windows 11 Fluent 2, and Material Design 3
  via shared design-system CSS tokens.
-->
<template>
  <!-- Navbar compact indicator + self-explanatory popover -->
  <div v-if="variant === 'nav'" ref="navRootRef" class="update-nav-wrap">
    <button
      v-if="showNavIndicator"
      type="button"
      class="update-nav-btn"
      :class="{ busy: isUpdating, done: updateCompleted }"
      :aria-expanded="popoverOpen"
      :aria-label="t('update.availableBadge', { version: latestVersionLabel })"
      @click="popoverOpen = !popoverOpen"
    >
      <LoaderCircle v-if="isUpdating" :size="15" class="spin" aria-hidden="true" />
      <CheckCircle2 v-else-if="updateCompleted" :size="15" aria-hidden="true" />
      <ArrowUpCircle v-else :size="15" aria-hidden="true" />
      <span class="update-nav-label">
        <template v-if="updateCompleted">{{ t('update.reloadedShort') }}</template>
        <template v-else-if="isUpdating">{{ progressBadgeText }}</template>
        <template v-else>{{ t('update.availableShort', { version: latestVersionLabel }) }}</template>
      </span>
    </button>

    <Transition name="update-pop">
      <div
        v-if="popoverOpen && showNavIndicator"
        class="update-popover"
        role="dialog"
        :aria-label="t('update.title')"
      >
        <div class="update-pop-head">
          <div class="update-pop-title">
            <ArrowUpCircle :size="17" aria-hidden="true" />
            <strong>{{ t('update.newVersionHeading', { version: latestVersionLabel }) }}</strong>
          </div>
          <button type="button" class="update-close-btn" :aria-label="t('common.close')" @click="popoverOpen = false">
            <X :size="15" />
          </button>
        </div>

        <p class="update-version-diff">
          <span>{{ currentVersionLabel }}</span>
          <ArrowRight :size="13" aria-hidden="true" />
          <strong>{{ latestVersionLabel }}</strong>
          <code v-if="latestCommitShort" class="commit-pill">{{ latestCommitShort }}</code>
        </p>

        <p v-if="releaseSummary" class="update-notes-excerpt">{{ releaseSummary }}</p>

        <div v-if="isUpdating || status.state === 'failed' || updateCompleted" class="update-progress-box">
          <p class="update-status-line" :class="{ error: status.state === 'failed' }">{{ activeStatusText }}</p>
          <div v-if="status.state === 'downloading'" class="update-progress-bar">
            <div class="update-progress-fill" :style="{ width: `${status.progressPercent ?? 8}%` }"></div>
          </div>
        </div>

        <div class="update-pop-actions">
          <template v-if="!isUpdating && !updateCompleted">
            <button
              v-if="checkResult?.canAutoUpdate"
              type="button"
              class="update-btn primary"
              @click="onApplyUpdate"
            >
              <Download :size="14" aria-hidden="true" />
              <span>{{ t('update.action.updateNow') }}</span>
            </button>
            <a
              v-else-if="checkResult?.releaseUrl"
              :href="checkResult.releaseUrl"
              target="_blank"
              rel="noreferrer"
              class="update-btn primary"
            >
              <ExternalLink :size="14" aria-hidden="true" />
              <span>{{ t('update.action.openRelease') }}</span>
            </a>
            <button type="button" class="update-btn" @click="onLater">
              {{ t('update.action.later') }}
            </button>
          </template>
          <a
            v-if="checkResult?.releaseUrl && checkResult?.canAutoUpdate"
            :href="checkResult.releaseUrl"
            target="_blank"
            rel="noreferrer"
            class="update-link"
          >
            {{ t('update.action.releaseNotes') }}
          </a>
        </div>
      </div>
    </Transition>
  </div>

  <!-- Settings About / Version & Update card -->
  <section v-else class="update-card">
    <div class="update-card-head">
      <div class="update-card-identity">
        <h3 class="section-title update-card-title">{{ t('update.sectionTitle') }}</h3>
        <div class="update-meta-row">
          <span class="update-meta-chip">
            {{ t('update.currentVersion') }}
            <strong>{{ currentVersionLabel }}</strong>
          </span>
          <span v-if="currentCommitShort" class="update-meta-chip mono">
            Git {{ currentCommitShort }}
          </span>
          <span v-if="runtimeRid" class="update-meta-chip mono">
            {{ runtimeRid }}
          </span>
        </div>
      </div>

      <div class="update-card-actions">
        <button
          type="button"
          class="update-btn"
          :disabled="checking || isUpdating"
          @click="onManualCheck"
        >
          <RefreshCw :size="15" :class="{ spin: checking }" aria-hidden="true" />
          <span>{{ checking ? t('update.checking') : t('update.action.checkNow') }}</span>
        </button>

        <button
          v-if="updateAvailable && checkResult?.canAutoUpdate && !isUpdating && !updateCompleted"
          type="button"
          class="update-btn primary"
          @click="onApplyUpdate"
        >
          <Download :size="15" aria-hidden="true" />
          <span>{{ t('update.action.updateNow') }}</span>
        </button>

        <a
          v-else-if="updateAvailable && checkResult?.releaseUrl"
          :href="checkResult.releaseUrl"
          target="_blank"
          rel="noreferrer"
          class="update-btn primary"
        >
          <ExternalLink :size="15" aria-hidden="true" />
          <span>{{ t('update.action.openRelease') }}</span>
        </a>
      </div>
    </div>

    <div class="update-state-banner" :class="cardStateTone">
      <LoaderCircle v-if="checking || isUpdating" :size="16" class="spin" aria-hidden="true" />
      <ArrowUpCircle v-else-if="updateAvailable" :size="16" aria-hidden="true" />
      <Sparkles v-else-if="isAhead" :size="16" aria-hidden="true" />
      <AlertTriangle v-else-if="checkError || status.state === 'failed'" :size="16" aria-hidden="true" />
      <CheckCircle2 v-else :size="16" aria-hidden="true" />
      <div class="update-state-body">
        <span>{{ cardStatusSummary }}</span>
        <a
          v-if="checkResult?.releaseUrl"
          :href="checkResult.releaseUrl"
          target="_blank"
          rel="noreferrer"
          class="update-link"
        >
          {{ t('update.action.releaseNotes') }}
        </a>
      </div>
    </div>

    <div v-if="status.state === 'downloading'" class="update-progress-bar mt">
      <div class="update-progress-fill" :style="{ width: `${status.progressPercent ?? 8}%` }"></div>
    </div>

    <p v-if="updateAvailable && releaseSummary" class="update-notes-excerpt card-notes">
      {{ releaseSummary }}
    </p>
  </section>
</template>

<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  X,
} from '@lucide/vue'
import { useI18n } from '../i18n/index.js'
import { useAppUpdate } from '../composables/useAppUpdate.js'

const props = defineProps({
  variant: { type: String, default: 'card' }, // 'nav' | 'card'
})

const apiBase = inject('apiBase', '')
const { t } = useI18n()
const {
  versionInfo,
  checkResult,
  checking,
  checkError,
  status,
  restarting,
  updateCompleted,
  updateAvailable,
  isAhead,
  isUpdating,
  showNavIndicator,
  fetchVersion,
  checkForUpdate,
  applyUpdate,
  dismissPrompt,
  scheduleInitialCheck,
} = useAppUpdate(apiBase)

const navRootRef = ref(null)
const popoverOpen = ref(false)

function fmtMb(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const currentVersionLabel = computed(() => {
  const v = checkResult.value?.currentVersion || versionInfo.value?.version || ''
  return v ? (v.startsWith('v') ? v : `v${v}`) : '—'
})

const currentCommitShort = computed(() => {
  const c = checkResult.value?.currentCommit || versionInfo.value?.gitCommit || ''
  return c && c !== 'unknown' ? c.slice(0, 7) : ''
})

const runtimeRid = computed(() => versionInfo.value?.rid || '')

const latestVersionLabel = computed(() => {
  const tag = checkResult.value?.latestTag || status.value.targetTag || ''
  return tag || '—'
})

const latestCommitShort = computed(() => {
  const c = checkResult.value?.latestCommit || ''
  return c ? c.slice(0, 7) : ''
})

const releaseSummary = computed(() => {
  const raw = String(checkResult.value?.releaseNotes || '').trim()
  if (!raw) return ''
  const lines = raw
    .split(/\r?\n/)
    .map(l => l.replace(/^#+\s*/, '').replace(/^[-*]\s*/, '· ').trim())
    .filter(Boolean)
    .slice(0, 3)
  const joined = lines.join(' / ')
  return joined.length > 180 ? `${joined.slice(0, 180)}…` : joined
})

const progressBadgeText = computed(() => {
  if (restarting.value) return t('update.state.restartingShort')
  if (status.value.state === 'downloading' && status.value.progressPercent != null) {
    return `${status.value.progressPercent}%`
  }
  return t('update.state.updatingShort')
})

const activeStatusText = computed(() => {
  if (updateCompleted.value) return t('update.state.completed')
  if (restarting.value) return t('update.state.restarting')
  switch (status.value.state) {
    case 'downloading':
      if (status.value.totalBytes) {
        return t('update.state.downloadingDetail', {
          pct: status.value.progressPercent ?? 0,
          downloaded: fmtMb(status.value.bytesDownloaded),
          total: fmtMb(status.value.totalBytes),
        })
      }
      return t('update.state.downloading')
    case 'verifying':
      return t('update.state.verifying')
    case 'launching':
    case 'launched':
      return t('update.state.restarting')
    case 'failed':
      return t('update.state.failed', { message: status.value.error || '' })
    default:
      return ''
  }
})

const cardStateTone = computed(() => {
  if (status.value.state === 'failed' || checkError.value) return 'warning'
  if (updateAvailable.value) return 'accent'
  return 'ok'
})

const cardStatusSummary = computed(() => {
  if (isUpdating.value || updateCompleted.value || status.value.state === 'failed') {
    return activeStatusText.value
  }
  if (checking.value) return t('update.checking')
  if (checkError.value) return t('update.error.checkFailed', { message: checkError.value })
  if (!checkResult.value) return t('update.notCheckedYet')
  if (updateAvailable.value) {
    const behind = checkResult.value.aheadBy || checkResult.value.behindBy
    if (typeof behind === 'number' && behind > 0) {
      return t('update.availableWithCommits', { version: latestVersionLabel.value, count: behind })
    }
    return t('update.availableSummary', { version: latestVersionLabel.value })
  }
  if (isAhead.value) {
    return t('update.aheadOfRelease', { version: latestVersionLabel.value })
  }
  return t('update.upToDate', { version: latestVersionLabel.value })
})

async function onManualCheck() {
  await fetchVersion(apiBase)
  await checkForUpdate(apiBase, { force: true })
}

async function onApplyUpdate() {
  await applyUpdate(apiBase)
}

function onLater() {
  popoverOpen.value = false
  dismissPrompt()
}

function onDocPointerDown(event) {
  if (!popoverOpen.value) return
  if (navRootRef.value && !navRootRef.value.contains(event.target)) {
    popoverOpen.value = false
  }
}

onMounted(() => {
  if (props.variant === 'nav') {
    scheduleInitialCheck(apiBase)
    window.addEventListener('pointerdown', onDocPointerDown, true)
  } else {
    if (!versionInfo.value) fetchVersion(apiBase)
    if (!checkResult.value) checkForUpdate(apiBase, { force: false })
  }
})

onBeforeUnmount(() => {
  if (props.variant === 'nav') {
    window.removeEventListener('pointerdown', onDocPointerDown, true)
  }
})
</script>

<style lang="scss" scoped>
.update-nav-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.update-nav-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 11px;
  border-radius: var(--radius-button, 0px);
  border: var(--frame-width, 1px) solid color-mix(in srgb, var(--primary-color) 65%, transparent);
  background: var(--container-primary-bg, color-mix(in srgb, var(--primary-color) 14%, var(--surface-card-control-bg, var(--surface-card))));
  color: var(--on-primary-container, var(--text-color));
  font: 600 0.82rem/1 inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 150ms ease, border-color 150ms ease, transform 120ms ease;

  &:hover {
    border-color: var(--primary-color);
    transform: translateY(-1px);
  }

  &.done {
    border-color: var(--success-color);
    color: var(--success-color);
  }
}

.update-popover {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  width: min(336px, calc(100vw - 24px));
  padding: 16px;
  z-index: 2600;
  border-radius: var(--radius-dialog, 0px);
  border: var(--flyout-border, var(--frame-width, 2px) solid var(--line-strong, var(--border-color)));
  background-color: var(--flyout-bg, var(--surface-card));
  background-image: var(--card-acrylic-noise, none);
  background-size: 128px 128px;
  backdrop-filter: var(--flyout-blur, var(--surface-flyout-blur, none));
  box-shadow: var(--flyout-shadow, 6px 6px 0 color-mix(in srgb, var(--primary-color) 65%, transparent));
  color: var(--text-color);
  display: grid;
  gap: 10px;
}

.update-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.update-pop-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--primary-color);
  font-size: 0.94rem;

  strong {
    color: var(--text-color);
  }
}

.update-close-btn {
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: var(--radius-button, 0px);
  background: transparent;
  color: var(--text-color-secondary);
  display: grid;
  place-items: center;
  cursor: pointer;

  &:hover {
    background: var(--state-hover, var(--surface-100));
    color: var(--text-color);
  }
}

.update-version-diff {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 0.84rem;
  color: var(--text-color-secondary);
  margin: 0;

  strong {
    color: var(--text-color);
    font-family: var(--ui-font-mono, monospace);
  }
}

.commit-pill {
  padding: 1px 6px;
  border-radius: var(--radius-chip, 0px);
  background: var(--surface-panel-bg);
  border: 1px solid var(--card-border-color, var(--line, var(--border-color)));
  font-size: 0.76rem;
  color: var(--text-color-secondary);
}

.update-notes-excerpt {
  margin: 0;
  font-size: 0.82rem;
  color: var(--text-color-secondary);
  line-height: 1.45;
  word-break: break-word;

  &.card-notes {
    margin-top: 10px;
  }
}

.update-progress-box {
  display: grid;
  gap: 6px;
}

.update-status-line {
  margin: 0;
  font-size: 0.82rem;
  color: var(--text-color);

  &.error {
    color: var(--danger-color);
  }
}

.update-progress-bar {
  height: 6px;
  border-radius: 999px;
  background: var(--surface-200);
  overflow: hidden;

  &.mt {
    margin-top: 10px;
  }
}

.update-progress-fill {
  height: 100%;
  background: var(--primary-color);
  transition: width 220ms ease;
}

.update-pop-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 2px;
}

.update-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 6px 13px;
  border-radius: var(--radius-button, 0px);
  border: var(--frame-width, 1px) solid var(--control-border, var(--line, var(--border-color)));
  background: var(--control-bg, var(--surface-card));
  color: var(--text-color);
  font: 600 0.84rem/1 inherit;
  text-decoration: none;
  cursor: pointer;
  transition: background-color 150ms ease, border-color 150ms ease;

  &:hover:not(:disabled) {
    border-color: var(--primary-color);
    background: var(--control-bg-hover, var(--surface-100));
  }

  &.primary {
    background: var(--primary-color);
    border-color: var(--primary-color);
    color: var(--on-primary, #ffffff);

    &:hover:not(:disabled) {
      filter: brightness(0.94);
    }
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.update-link {
  margin-inline-start: auto;
  font-size: 0.8rem;
  font-weight: 500;
  color: var(--primary-color);
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
}

.update-card {
  display: grid;
  gap: 12px;
}

.update-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 16px;
}

.update-card-title {
  margin-bottom: 8px;
}

.update-meta-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.update-meta-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  border-radius: var(--radius-chip, 0px);
  border: 1px solid var(--card-border-color, var(--line, var(--border-color)));
  background: color-mix(in srgb, var(--surface-100) var(--surface-control-alpha, 100%), transparent);
  color: var(--text-color-secondary);
  font-size: 0.8rem;

  strong {
    color: var(--text-color);
    font-family: var(--ui-font-mono, monospace);
  }
}

.update-card-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.update-state-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: var(--radius-md, 0px);
  border: 1px solid var(--card-border-color, var(--line, var(--border-color)));
  background: color-mix(in srgb, var(--surface-100) var(--surface-control-alpha, 100%), transparent);
  font-size: 0.86rem;
  color: var(--text-color);

  &.accent {
    border-color: color-mix(in srgb, var(--primary-color) 50%, transparent);
    background: color-mix(in srgb, var(--primary-color) 10%, var(--card-bg, var(--surface-card)));
  }

  &.warning {
    border-color: color-mix(in srgb, var(--warning-color) 48%, transparent);
    background: color-mix(in srgb, var(--warning-color) 10%, var(--card-bg, var(--surface-card)));
  }
}

.update-state-body {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.spin {
  animation: spin 1s linear infinite;
}

.update-pop-enter-active,
.update-pop-leave-active {
  transition: opacity 150ms ease, transform 170ms cubic-bezier(0.2, 0, 0, 1);
  transform-origin: top right;
}

.update-pop-enter-from,
.update-pop-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.97);
}
</style>
