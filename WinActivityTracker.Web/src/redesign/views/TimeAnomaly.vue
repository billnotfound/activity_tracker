<!--
  Time Anomaly panel — /time
  Shows NTP reference status + the anomaly list.
  Pending and Confirmed anomalies let the user pick a direction (pre/post);
  Applied anomalies can be restored;
  Suspicious/Drift can be ignored.
-->
<template>
  <div class="time-anomaly-page" :class="{ embedded }">
    <h2 v-if="!embedded" class="page-title">{{ t('timeAnomaly.title') }}</h2>

    <div v-if="loadError" class="ui-notice error" role="alert">{{ loadError }} <button class="p-button p-button-secondary" @click="load">{{ t('common.retry') }}</button></div>
    <div v-else-if="!loaded" class="ui-notice">{{ t('common.loading') }}</div>
    <!-- Current status card -->
    <section v-if="loaded" class="memphis-box status-card">
      <h3 class="section-title">{{ t('timeAnomaly.statusCard.title') }}</h3>
      <div class="current-time-state" :class="{ problem: activeTotal, unavailable: ntp.succeeded === false }">
        <TriangleAlert v-if="activeTotal" :size="24" />
        <CircleCheck v-else :size="24" />
        <div>
          <b>{{ activeTotal ? t('timeAnomaly.currentProblem', { count: activeTotal }) : t('timeAnomaly.currentClear') }}</b>
          <span v-if="ntp.succeeded === false">{{ t('timeAnomaly.referenceUnavailable') }}</span>
        </div>
      </div>
      <div class="status-grid">
        <div class="status-item">
          <span>{{ t('timeAnomaly.ntpEnabled') }}</span>
          <b>{{ ntp.useNtp ? '✓' : '✗' }}</b>
        </div>
        <div class="status-item">
          <span>{{ t('timeAnomaly.ntpLastQuery') }}</span>
          <b>{{ formatNtpTime(ntp.lastQueryAt) }}</b>
        </div>
        <div class="status-item">
          <span>{{ t('timeAnomaly.ntpOffset') }}</span>
          <b>{{ ntp.offsetSeconds != null ? ntp.offsetSeconds + 's' : '—' }}</b>
        </div>
        <div class="status-item">
          <span>{{ t('timeAnomaly.ntpLatency') }}</span>
          <b>{{ ntp.latencyMs != null ? ntp.latencyMs + 'ms' : '—' }}</b>
        </div>
      </div>
      <div class="status-actions">
        <Button :label="t('timeAnomaly.ntpCheckNow')" @click="checkNtp" :loading="checking" />
      </div>
    </section>

    <!-- Anomaly list -->
    <section v-if="loaded" class="memphis-box list-card">
      <h3 class="section-title">{{ t('timeAnomaly.list.title') }}</h3>
      <button v-if="!activeTotal" type="button" class="empty empty-action" @click="startManualCorrection">
        <CircleCheck :size="28" />
        <b>{{ t('timeAnomaly.currentClear') }}</b>
        <span>{{ t('timeAnomaly.emptyAction') }}</span>
      </button>
      <div v-for="a in activeItems" :key="a.id" class="anomaly-row" :data-status="a.status">
        <div class="anomaly-meta">
          <span class="badge" :class="'badge-' + a.status">{{ t('timeAnomaly.status.' + a.status) }}</span>
          <span>{{ sourceLabel(a.source) }}</span>
          <span>{{ formatOffset(a.offsetSeconds) }}</span>
          <span>{{ formatTime(a.detectedAt) }}</span>
        </div>
        <div class="time-change">
          <div class="time-point before">
            <span>{{ t('timeAnomaly.beforeChange') }}</span>
            <b>{{ timeChange(a).before }}</b>
          </div>
          <ArrowRight :size="20" class="time-arrow" />
          <div class="time-point after">
            <span>{{ t('timeAnomaly.afterChange') }}</span>
            <b>{{ timeChange(a).after }}</b>
          </div>
        </div>
        <span v-if="a.note" class="note">{{ a.note }}</span>
        <div class="actions">
          <!-- Pending → direction choice (pre/post) -->
          <template v-if="a.status === 'Pending'">
            <Button :label="t('timeAnomaly.direction.pre')" size="small" @click="apply(a, 'pre')" />
            <Button :label="t('timeAnomaly.direction.post')" size="small" @click="apply(a, 'post')" />
          </template>
          <!-- Confirmed → direction choice (pre/post) -->
          <template v-else-if="a.status === 'Confirmed'">
            <Button :label="t('timeAnomaly.direction.pre')" size="small" @click="apply(a, 'pre')" />
            <Button :label="t('timeAnomaly.direction.post')" size="small" @click="apply(a, 'post')" />
          </template>
          <!-- Applied → restore -->
          <Button v-else-if="a.status === 'Applied'"
            :label="t('timeAnomaly.restore')" size="small" @click="restore(a)" />
          <!-- Suspicious/Drift → ignore -->
          <Button v-else-if="a.status === 'Suspicious' || a.status === 'Drift'"
            :label="t('timeAnomaly.ignore')" size="small" @click="ignore(a)" />
          <Button v-if="a.status === 'Confirmed' || a.status === 'Pending'"
            :label="t('timeAnomaly.reviewHistory')" size="small" severity="secondary" @click="reviewInHistory(a)" />
        </div>
      </div>
      <button v-if="activeTotal" type="button" class="manual-correction-link" @click="startManualCorrection">
        <MousePointer2 :size="16" /> {{ t('timeAnomaly.manualAction') }}
      </button>
      <div v-if="archivedTotal" class="archive-section">
        <button type="button" class="archive-toggle" :aria-expanded="showHistory" @click="showHistory = !showHistory">
          <ChevronDown :size="17" :class="{ open: showHistory }" />
          {{ t('timeAnomaly.historyRecords', { count: archivedTotal }) }}
        </button>
        <Transition name="archive-expand">
          <div v-if="showHistory" class="archive-list">
            <article v-for="a in archivedItems" :key="a.id" class="archive-row">
              <span class="badge" :class="'badge-' + a.status">{{ t('timeAnomaly.status.' + a.status) }}</span>
              <span>{{ sourceLabel(a.source) }}</span>
              <span>{{ formatOffset(a.offsetSeconds) }}</span>
              <time>{{ formatTime(a.detectedAt) }}</time>
              <small v-if="a.note">{{ a.note }}</small>
              <Button v-if="a.status === 'Applied'" :label="t('timeAnomaly.restore')" size="small" @click="restore(a)" />
            </article>
          </div>
        </Transition>
      </div>
    </section>

    <!-- Preview confirmation dialog -->
    <Dialog v-model:visible="showPreview" :header="t('timeAnomaly.applyConfirm')" modal>
      <p class="preview-text">{{ t('timeAnomaly.applyPreview', {
        total: preview.total, tables: preview.tableNames.join(listSep) }) }}</p>
      <div class="dialog-actions">
        <Button :label="t('timeAnomaly.applyConfirm')" @click="confirmApply" />
        <Button :label="t('common.cancel')" severity="secondary" text @click="showPreview = false" />
      </div>
    </Dialog>
  </div>
</template>

<script setup>
import { ref, computed, inject, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from '../../i18n/index.js'
import { parseUtcTs, toLocalDatetimeString } from '../../utils/time.js'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { ArrowRight, ChevronDown, CircleCheck, MousePointer2, TriangleAlert } from '@lucide/vue'

defineProps({ embedded: { type: Boolean, default: false } })

const apiBase = inject('apiBase')
const { t, locale } = useI18n()
const router = useRouter()

const loaded = ref(false)
const loadError = ref('')
const items = ref([])
const ntp = ref({})
const checking = ref(false)
const showPreview = ref(false)
const preview = ref({ total: 0, tableNames: [] })
const pendingApply = ref(null)
const showHistory = ref(false)
const activeTotal = ref(0)
const archivedTotal = ref(0)

// Locale-aware list separator for the preview text
const listSep = computed(() => (locale.value === 'zh-CN' ? '、' : ', '))
const activeStatuses = new Set(['Confirmed', 'Pending', 'Suspicious', 'Drift'])
const activeItems = computed(() => items.value.filter(item => activeStatuses.has(item.status)))
const archivedItems = computed(() => items.value.filter(item => !activeStatuses.has(item.status)))

async function load() {
  loaded.value = false
  loadError.value = ''
  try {
    const [activeResponse, archivedResponse] = await Promise.all([
      fetch(`${apiBase}/api/time-anomalies?limit=500&scope=active`),
      fetch(`${apiBase}/api/time-anomalies?limit=500&scope=archived`),
    ])
    if (!activeResponse.ok || !archivedResponse.ok) throw new Error(`HTTP ${activeResponse.status}/${archivedResponse.status}`)
    const [activeJson, archivedJson] = await Promise.all([
      activeResponse.json(), archivedResponse.json(),
    ])
    const active = activeJson.items || []
    const archived = archivedJson.items || []
    items.value = [...active, ...archived]
    activeTotal.value = Number(activeJson.total ?? activeJson.activeCount ?? active.length)
    archivedTotal.value = Number(archivedJson.total ?? archivedJson.archivedCount ?? archived.length)
    ntp.value = activeJson.ntp || {}
    loaded.value = true
  } catch (e) {
    loadError.value = t('settings.operationFailed', { message: e.message })
  }
}
async function checkNtp() {
  checking.value = true
  try {
    await fetch(`${apiBase}/api/time-anomalies/ntp-check`, { method: 'POST' })
    await load()
  } finally {
    checking.value = false
  }
}
async function apply(a, direction) {
  const q = new URLSearchParams({ preview: 'true' })
  if (direction) q.set('direction', direction)
  const r = await fetch(`${apiBase}/api/time-anomalies/${a.id}/apply?${q}`, { method: 'POST' })
  if (!r.ok) return
  const j = await r.json()
  const counts = j.tableCounts || {}
  preview.value = {
    total: Object.values(counts).reduce((x, y) => x + y, 0),
    tableNames: Object.keys(counts),
  }
  pendingApply.value = { a, direction }
  showPreview.value = true
}
async function confirmApply() {
  const { a, direction } = pendingApply.value || {}
  if (!a) return
  const q = new URLSearchParams()
  if (direction) q.set('direction', direction)
  await fetch(`${apiBase}/api/time-anomalies/${a.id}/apply?${q}`, { method: 'POST' })
  showPreview.value = false
  await load()
}
async function restore(a) {
  await fetch(`${apiBase}/api/time-anomalies/${a.id}/restore`, { method: 'POST' })
  await load()
}
async function ignore(a) {
  await fetch(`${apiBase}/api/time-anomalies/${a.id}/ignore`, { method: 'POST' })
  await load()
}
function formatTime(v) {
  const d = v instanceof Date ? v : parseUtcTs(v)
  return d ? d.toLocaleString() : '—'
}
function formatNtpTime(v) {
  const d = parseUtcTs(v)
  return d ? d.toLocaleString() : t('timeAnomaly.ntpNever')
}
function formatOffset(value) {
  const seconds = Number(value || 0)
  return `${seconds > 0 ? '+' : ''}${seconds.toLocaleString()}s`
}
function shiftTime(value, seconds) {
  const date = value instanceof Date ? value : parseUtcTs(value)
  if (!date) return null
  return new Date(date.getTime() + seconds * 1000)
}
function formatRange(from, to) {
  const fromDate = from instanceof Date ? from : parseUtcTs(from)
  const toDate = to instanceof Date ? to : parseUtcTs(to)
  if (!fromDate && !toDate) return '—'
  if (!toDate || fromDate?.getTime() === toDate.getTime()) return fromDate?.toLocaleString() || toDate.toLocaleString()
  return `${fromDate?.toLocaleString() || '—'} — ${toDate.toLocaleString()}`
}
function timeChange(anomaly) {
  if (anomaly.oldTime || anomaly.newTime) {
    return {
      before: formatTime(anomaly.oldTime),
      after: formatTime(anomaly.newTime),
    }
  }

  const correction = -Number(anomaly.offsetSeconds || 0)
  const shiftedFrom = shiftTime(anomaly.fromWall, correction)
  const shiftedTo = shiftTime(anomaly.toWall, correction)
  return {
    before: formatRange(anomaly.fromWall, anomaly.toWall),
    after: formatRange(shiftedFrom, shiftedTo),
  }
}
function sourceLabel(source) {
  return source === 'User' ? t('timeAnomaly.sourceUser') : source
}
function startManualCorrection() {
  router.push({ path: '/history', query: { timeSelect: '1' } })
}
function reviewInHistory(anomaly) {
  const points = [anomaly.fromWall, anomaly.toWall, anomaly.oldTime, anomaly.newTime]
    .map(value => parseUtcTs(value)?.getTime())
    .filter(value => Number.isFinite(value))
  const anchor = points.length
    ? Math.min(...points)
    : parseUtcTs(anomaly.detectedAt)?.getTime() ?? Date.now()
  const sourceEnd = points.length > 1
    ? Math.max(...points)
    : anchor + Math.max(60, Math.abs(Number(anomaly.offsetSeconds) || 0)) * 1000
  const correction = -Number(anomaly.offsetSeconds || 0) * 1000
  const padding = Math.max(30 * 60 * 1000, Math.abs(correction) * .5)
  const from = new Date(Math.min(anchor, anchor + correction) - padding)
  const to = new Date(Math.max(sourceEnd, sourceEnd + correction) + padding)
  router.push({
    path: '/history',
    query: {
      timeSelect: '1',
      anomalyId: String(anomaly.id),
      from: toLocalDatetimeString(from),
      to: toLocalDatetimeString(to),
    },
  })
}
onMounted(load)
</script>

<style lang="scss" scoped>
.time-anomaly-page {
  width: 100%;
}

.time-anomaly-page.embedded .status-card { margin-top: 0; }

.section-title {
  font-family: var(--ui-font-display);
  font-size: 1rem;
  font-weight: 600;
  margin-bottom: 14px;
  color: var(--text-color);
}

.memphis-box {
  background: var(--card-bg);
  border: var(--card-border-width) solid var(--card-border-color);
  border-radius: var(--radius-card);
  box-shadow: var(--card-shadow);
  padding: var(--card-padding);
  transition:
    background-color var(--motion-normal) var(--motion-standard),
    border-color var(--motion-normal) var(--motion-standard),
    border-radius var(--motion-normal) var(--motion-standard),
    box-shadow var(--motion-normal) var(--motion-standard);
}

.list-card {
  margin-top: 20px;
  min-height: 200px;
}

.status-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}

.status-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 16px;
  border-radius: var(--radius-md);
  border: 1px solid var(--card-border-color);
  background: var(--surface-panel-bg);

  span {
    font-size: 0.8rem;
    color: var(--text-color-secondary);
  }

  b {
    font-family: var(--ui-font-mono);
    font-size: 1.05rem;
    color: var(--text-color);
    word-break: break-all;
  }
}

.status-actions {
  display: flex;
  gap: 10px;
}

.current-time-state {
  margin-bottom: 16px;
  padding: 12px 16px;
  border-radius: var(--radius-md);
  border: 1px solid color-mix(in oklab, var(--success-color) 36%, transparent);
  background: color-mix(in oklab, var(--success-color) 10%, var(--surface-card-control-bg));
  color: var(--text-color);
  display: flex;
  align-items: center;
  gap: 12px;

  > svg { color: var(--success-color); flex: 0 0 auto; }
  > div { display: grid; gap: 3px; }
  b { font-size: 0.92rem; }
  span { color: var(--text-color-secondary); font-size: 0.8rem; }
  &.unavailable { border-color: var(--card-border-color); background: var(--surface-panel-bg); }
  &.unavailable > svg { color: var(--text-color-secondary); }
  &.problem { border-color: color-mix(in oklab, var(--warning-color) 40%, transparent); background: color-mix(in oklab, var(--warning-color) 10%, var(--surface-card-control-bg)); }
  &.problem > svg { color: var(--warning-color); }
}

.anomaly-row {
  display: grid;
  gap: 14px;
  padding: 16px;
  border-radius: var(--radius-md);
  border: 1px solid var(--card-border-color);
  margin-bottom: 12px;
  background: var(--surface-card-control-bg);
  transition: border-color var(--motion-fast) var(--motion-standard), box-shadow var(--motion-fast) var(--motion-standard);

  &:hover {
    border-color: color-mix(in oklab, var(--primary-color) 48%, var(--card-border-color));
    box-shadow: var(--card-shadow);
  }

  .badge {
    padding: 3px 10px;
    border-radius: var(--radius-pill);
    background: var(--surface-panel-bg);
    font-size: 0.76rem;
    font-weight: 600;
    color: var(--text-color-secondary);

    &.badge-Suspicious,
    &.badge-Drift { background: color-mix(in oklab, var(--warning-color) 16%, transparent); color: var(--warning-color); }
    &.badge-Confirmed { background: color-mix(in oklab, var(--danger-color) 16%, transparent); color: var(--danger-color); }
    &.badge-Pending { background: var(--container-secondary-bg); color: var(--on-secondary-container); }
    &.badge-Applied { background: color-mix(in oklab, var(--success-color) 16%, transparent); color: var(--success-color); }
  }

  .note {
    font-size: 0.84rem;
    color: var(--text-color-secondary);
  }

  .actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
}

.anomaly-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  color: var(--text-color-secondary);
  font-size: 0.82rem;
}

.archive-section { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--card-border-color); }
.archive-toggle {
  width: 100%;
  min-height: 38px;
  padding: 8px 12px;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-md);
  background: var(--surface-panel-bg);
  color: var(--text-color);
  font: inherit;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;

  &:hover { background: var(--control-bg-hover); }
}
.archive-toggle svg { transition: transform 160ms ease; }
.archive-toggle svg.open { transform: rotate(180deg); }
.archive-list {
  display: grid;
  margin-top: 10px;
  border: 1px solid var(--card-border-color);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.archive-row {
  min-width: 0;
  padding: 10px 14px;
  border-bottom: 1px solid var(--card-border-color);
  display: grid;
  grid-template-columns: auto auto auto minmax(150px, 1fr) auto;
  align-items: center;
  gap: 10px;
  color: var(--text-color-secondary);
  font-size: 0.82rem;
}
.archive-row:last-child { border-bottom: 0; }
.archive-row small { grid-column: 1 / -1; overflow-wrap: anywhere; }
.archive-row .badge { padding: 2px 8px; border-radius: var(--radius-pill); background: var(--surface-panel-bg); font-weight: 600; color: var(--text-color-secondary); }
.archive-row .badge-Applied { background: color-mix(in oklab, var(--success-color) 16%, transparent); color: var(--success-color); }
.archive-row button { justify-self: end; }
.archive-expand-enter-active, .archive-expand-leave-active { transition: opacity 150ms ease, transform 180ms var(--motion-decel); transform-origin: top; }
.archive-expand-enter-from, .archive-expand-leave-to { opacity: 0; transform: scaleY(0.95) translateY(-4px); }

.time-change {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: stretch;
  gap: 12px;
}

.time-point {
  min-width: 0;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--card-border-color);
  background: var(--surface-panel-bg);
  display: grid;
  gap: 5px;

  span {
    color: var(--text-color-secondary);
    font-size: 0.76rem;
    font-weight: 600;
  }

  b {
    color: var(--text-color);
    font-family: var(--ui-font-mono);
    font-size: 0.88rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  &.after {
    border-color: color-mix(in oklab, var(--primary-color) 45%, var(--card-border-color));
    background: color-mix(in oklab, var(--container-primary-bg) 42%, var(--surface-panel-bg));
  }
}

.time-arrow {
  align-self: center;
  color: var(--primary-color);
}

.empty {
  text-align: center;
  padding: 32px;
  color: var(--text-color-secondary);
}

.empty-action {
  width: 100%;
  border-radius: var(--radius-md);
  border: 1.5px dashed var(--control-border);
  background: var(--surface-panel-bg);
  cursor: pointer;
  display: grid;
  justify-items: center;
  gap: 6px;
  color: var(--success-color);
  transition: border-color var(--motion-fast) var(--motion-standard), background-color var(--motion-fast) var(--motion-standard);

  span { color: var(--text-color-secondary); }
  &:hover { border-color: var(--primary-color); background: var(--surface-card-control-bg); }
}

.manual-correction-link {
  min-height: 36px;
  margin-top: 6px;
  padding: 7px 14px;
  border-radius: var(--radius-button);
  border: 1px solid color-mix(in oklab, var(--primary-color) 42%, var(--control-border));
  background: var(--container-primary-bg);
  color: var(--on-primary-container);
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.preview-text {
  margin-bottom: 20px;
  color: var(--text-color-secondary);
  line-height: 1.6;
}

.dialog-actions {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
}

@media (max-width: 700px) {
  .time-change {
    grid-template-columns: 1fr;
  }

  .time-arrow {
    transform: rotate(90deg);
    justify-self: center;
  }

  .archive-row { grid-template-columns: auto 1fr; }
  .archive-row time, .archive-row small { grid-column: 1 / -1; }
}
</style>
