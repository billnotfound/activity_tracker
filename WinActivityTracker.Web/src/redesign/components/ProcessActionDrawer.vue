<template>
  <Teleport to="body">
    <Transition name="drawer-fade">
      <div v-if="visible" class="action-shell" @pointerdown.self="close">
        <aside ref="drawerRef" class="action-drawer" tabindex="-1" role="dialog" aria-modal="true" :aria-label="t('processActions.title')">
          <div class="origin-line" aria-hidden="true"><span></span></div>
          <header class="drawer-header">
            <div class="process-mark" :style="{ '--process-color': processColor }">
              <img v-if="displayIcon" :src="displayIcon" alt="" />
              <span v-else>{{ processInitial }}</span>
            </div>
            <div class="drawer-heading">
              <h2>{{ displayName }}</h2>
              <small v-if="displayName !== processName">{{ processName }}</small>
              <small v-if="tagScope === 'process-title'">{{ windowTitle }}</small>
            </div>
            <button class="drawer-close" type="button" :aria-label="t('common.close')" @click="close">
              <X :size="20" />
            </button>
          </header>

          <div class="drawer-content">
            <button v-if="view !== 'menu'" class="back-button" type="button" @click="goBack">
              <ArrowLeft :size="16" /> {{ t('processActions.back') }}
            </button>

            <div v-if="message" class="drawer-message" :class="messageType">{{ message }}</div>

            <div v-if="view === 'menu'" class="action-menu">
              <button type="button" :data-hint="t('processActions.usageHelp')" @click="openUsage">
                <ListTree :size="20" />
                <span><b>{{ t('processActions.usage') }}</b></span>
                <ChevronRight :size="18" />
              </button>
              <button v-if="allowIsolate" type="button" :data-hint="t('processActions.onlyProcessHelp')" @click="isolate">
                <Focus :size="20" />
                <span><b>{{ t('processActions.onlyProcess') }}</b></span>
                <ChevronRight :size="18" />
              </button>
              <button type="button" :data-hint="t('processActions.normalizeHelp')" @click="view = 'normalize'">
                <CaseUpper :size="20" />
                <span><b>{{ t('processActions.normalize') }}</b></span>
                <ChevronRight :size="18" />
              </button>
              <button type="button" :data-hint="t('processActions.addTagHelp')" @click="view = 'tag'">
                <Tags :size="20" />
                <span><b>{{ t('processActions.addTag') }}</b></span>
                <ChevronRight :size="18" />
              </button>
              <button type="button" :data-hint="hasAnomalies ? t('processActions.timeDetected') : t('processActions.timeClear')" @click="view = 'time'">
                <Clock3 :size="20" />
                <span>
                  <b>{{ t('processActions.time') }}</b>
                </span>
                <ChevronRight :size="18" />
              </button>
              <button type="button" class="danger-action" :data-hint="t('processActions.hideHelp')" @click="view = 'hide'">
                <EyeOff :size="20" />
                <span><b>{{ t(tagScope === 'process-title' ? 'processActions.hideTitle' : 'processActions.hide') }}</b></span>
                <ChevronRight :size="18" />
              </button>
            </div>

            <section v-else-if="view === 'usage'" class="drawer-section usage-section">
              <div class="range-summary">{{ rangeSummary }}</div>

              <div v-if="visibleParents.length || relations.children?.length" class="relations-card">
                <div v-for="parent in visibleParents" :key="`p-${parent.processId}`" class="relation-line parent-line">
                  <span>{{ t('processActions.parent') }}</span><i></i><b>{{ parent.name }} <small>#{{ parent.processId }}</small></b>
                </div>
                <div v-for="child in relations.children" :key="`c-${child.processId}`" class="relation-line">
                  <span>{{ t('processActions.children') }}</span><i></i><b>{{ child.name }} <small>#{{ child.processId }}</small></b>
                </div>
              </div>

              <div class="usage-list" :aria-busy="usageLoading">
                <div v-if="usageLoading" class="usage-empty">{{ t('common.loading') }}</div>
                <article v-for="item in usageItems" v-else :key="`${item.timestamp}-${item.windowTitle}`" class="usage-item">
                  <time>{{ formatDateTime(item.timestamp) }}</time>
                  <b>{{ item.windowTitle || processName }}</b>
                  <span>{{ fmtShortDur(item.durationSeconds) }}</span>
                </article>
                <div v-if="!usageLoading && !usageItems.length" class="usage-empty">{{ t('history.noData') }}</div>
              </div>

              <button type="button" class="primary-action" @click="goHistory(true)">
                <History :size="17" /> {{ t('processActions.openHistory') }}
              </button>
            </section>

            <section v-else-if="view === 'replace'" class="drawer-section">
              <div class="field-block readonly-field">
                <label>{{ t('processActions.processField') }}</label>
                <div>{{ processName }}</div>
              </div>
              <div class="field-block">
                <label for="replacement-title">{{ t('processActions.replaceWith') }}</label>
                <input id="replacement-title" v-model="canonicalTitle" class="action-input" type="text" :placeholder="t('processActions.canonicalPlaceholder')" />
              </div>
              <button type="button" class="primary-action" :disabled="saving || !canonicalTitle.trim()" @click="saveReplacement">
                <Save :size="17" /> {{ t('common.save') }}
              </button>
            </section>

            <section v-else-if="view === 'normalize'" class="drawer-section">
              <div class="field-block readonly-field">
                <label>{{ t('processActions.processField') }}</label>
                <div>{{ processName }}</div>
              </div>
              <div class="field-block">
                <label for="canonical-title">{{ t('processActions.canonicalTitle') }}</label>
                <input id="canonical-title" v-model="canonicalTitle" class="action-input" type="text" :placeholder="t('processActions.canonicalPlaceholder')" />
              </div>
              <RegexBuilder v-model="titleRegex" :initial-text="windowTitle" />
              <button type="button" class="primary-action" :disabled="saving || !canonicalTitle || !titleRegex" @click="saveTitleRule">
                <Save :size="17" /> {{ t('common.save') }}
              </button>
            </section>

            <section v-else-if="view === 'tag'" class="drawer-section">
              <div class="field-block readonly-field">
                <label>{{ t('processActions.processField') }}</label>
                <div>{{ processName }}</div>
              </div>

              <div class="tag-drafts">
                <article v-for="(draft, index) in tagDrafts" :key="draft.id" class="tag-draft-card">
                  <div class="tag-input-row">
                    <input v-model="draft.name" class="action-input" type="text" :placeholder="t('tags.placeholder.tag')" />
                    <button type="button" class="tag-row-action" :aria-label="index === tagDrafts.length - 1 ? t('tags.addRule') : t('common.delete')" @click="index === tagDrafts.length - 1 ? addTagRow() : removeTagRow(index)">
                      <Transition name="icon-morph" mode="out-in">
                        <Plus v-if="index === tagDrafts.length - 1" key="plus" :size="18" />
                        <X v-else key="remove" :size="18" />
                      </Transition>
                    </button>
                  </div>

                  <div class="parameter-grid">
                    <label>
                      <span>{{ t('tags.column.weight') }}</span>
                      <input v-model.number="draft.weight" class="action-input" type="number" />
                    </label>
                    <label>
                      <span>{{ t('tags.column.mode') }}</span>
                      <span class="mode-toggle" role="group">
                        <button type="button" :class="{ active: draft.mode === 'Coexist' }" :aria-pressed="draft.mode === 'Coexist'" @click="setDraftMode(draft, 'Coexist')">{{ t('processActions.mode.coexist') }}</button>
                        <button type="button" :class="{ active: draft.mode === 'Overwrite' }" :aria-pressed="draft.mode === 'Overwrite'" @click="setDraftMode(draft, 'Overwrite')">{{ t('processActions.mode.overwrite') }}</button>
                      </span>
                    </label>
                  </div>

                  <button v-if="draft.mode === 'Coexist' && !draft.useTitle" type="button" class="title-match-toggle" @click="draft.useTitle = true">
                    <Plus :size="15" /> {{ t('processActions.optionalTitleMatch') }}
                  </button>
                  <div v-if="draft.mode === 'Overwrite' || draft.useTitle" class="draft-matcher">
                    <div class="draft-matcher-title">
                      <span>{{ draft.mode === 'Overwrite' ? t('processActions.requiredTitleMatch') : t('processActions.optionalTitleMatch') }}</span>
                      <button v-if="draft.mode === 'Coexist'" type="button" :aria-label="t('common.close')" @click="draft.useTitle = false; draft.titleRegex = ''"><X :size="15" /></button>
                    </div>
                    <RegexBuilder v-model="draft.titleRegex" :initial-text="draft.seedTitle" />
                    <small v-if="draft.mode === 'Overwrite' && !draft.titleRegex" class="draft-error">{{ t('processActions.overwriteNeedsTitle') }}</small>
                  </div>
                </article>
              </div>

              <button type="button" class="primary-action" :disabled="saving || !validTagDrafts" @click="saveTags">
                <Save :size="17" /> {{ t('common.save') }}
              </button>
              <button type="button" class="secondary-action" @click="goHistory(false)">
                <History :size="17" /> {{ t('processActions.openHistory') }}
              </button>
            </section>

            <section v-else-if="view === 'time'" class="drawer-section time-section">
              <div class="time-state" :class="{ clear: !hasAnomalies }">
                <CircleCheck v-if="!hasAnomalies" :size="28" />
                <TriangleAlert v-else :size="28" />
                <div>
                  <b>{{ hasAnomalies ? t('processActions.timeStatusDetected') : t('processActions.timeStatusClear') }}</b>
                </div>
              </div>
              <button type="button" class="primary-action" @click="selectTime">
                <MousePointer2 :size="17" /> {{ t('processActions.selectTime') }}
              </button>
            </section>

            <section v-else-if="view === 'hide'" class="drawer-section hide-section">
              <div class="danger-warning">
                <TriangleAlert :size="30" />
                <div>
                  <b>{{ t('processActions.hideWarningTitle') }}</b>
                  <p>{{ t(tagScope === 'process-title' ? 'processActions.hideTitleWarning' : 'processActions.hideWarningBody', { process: processName, title: windowTitle }) }}</p>
                </div>
              </div>
              <label class="confirm-check">
                <input v-model="hideConfirmed" type="checkbox" />
                <span>{{ t(tagScope === 'process-title' ? 'processActions.hideTitleConfirm' : 'processActions.hideConfirm') }}</span>
              </label>
              <button type="button" class="danger-confirm" :disabled="saving || !hideConfirmed" @click="hideProcess">
                <EyeOff :size="17" /> {{ t('processActions.hide') }}
              </button>
            </section>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { computed, inject, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowLeft, CaseUpper, ChevronRight, CircleCheck, Clock3, EyeOff, Focus,
  History, ListTree, MousePointer2, Plus, Save, Tags, TriangleAlert, X,
} from '@lucide/vue'
import { useModalFocus } from '../../composables/useModalFocus.js'
import RegexBuilder from './RegexBuilder.vue'
import { useI18n } from '../../i18n/index.js'
import { fmtShortDur, parseUtcTs, toLocalDatetimeString } from '../../utils/time.js'
import { escapeRegex, exactTagTitlePattern, isExactTagTarget } from '../../utils/tagRules.js'
import { configWriteHeaders, ensureConfigWriteSucceeded } from '../../utils/configVersion.js'

const props = defineProps({
  visible: { type: Boolean, default: false },
  process: { type: Object, default: () => ({}) },
  rangeStart: { type: Date, default: null },
  rangeEnd: { type: Date, default: null },
  allowIsolate: { type: Boolean, default: false },
  initialView: { type: String, default: 'menu' },
  returnToPopup: { type: Boolean, default: false },
  initialTagNames: { type: Array, default: () => [] },
  tagScope: { type: String, default: 'process' },
  processColor: { type: String, default: 'var(--primary-color)' },
  icon: { type: String, default: '' },
})
const emit = defineEmits(['update:visible', 'isolate', 'select-time', 'changed', 'return-to-menu'])
const apiBase = inject('apiBase')
const router = useRouter()
const { t } = useI18n()

const view = ref('menu')
const usageItems = ref([])
const usageLoading = ref(false)
const relations = ref({ parents: [], children: [] })
const anomalyItems = ref([])
const message = ref('')
const messageType = ref('success')
const canonicalTitle = ref('')
const titleRegex = ref('')
const tagDrafts = ref([])
let tagDraftId = 0
const hideConfirmed = ref(false)
const saving = ref(false)
const fetchedIcon = ref('')

const processName = computed(() => props.process?.processName || props.process?.name || '')
const displayName = computed(() => props.process?.displayName || processName.value)
const windowTitle = computed(() => props.process?.windowTitle || props.process?.title || '')
const rawWindowTitle = computed(() => props.process?.rawWindowTitle || windowTitle.value)
const processInitial = computed(() => (processName.value[0] || '?').toUpperCase())
const displayIcon = computed(() => props.icon || fetchedIcon.value)
const validTagDrafts = computed(() => {
  const active = tagDrafts.value.filter(draft => draft.name.trim())
  return active.length > 0 && active.every(draft =>
    (props.tagScope !== 'process-title' && draft.mode !== 'Overwrite') || !!draft.titleRegex.trim())
})
function anomalyBounds(item) {
  const points = [item.oldTime, item.newTime, item.fromWall, item.toWall]
    .map(value => parseUtcTs(value)?.getTime())
    .filter(value => Number.isFinite(value))
  if (points.length >= 2) return [Math.min(...points), Math.max(...points)]
  const anchor = points[0] ?? parseUtcTs(item.detectedAt)?.getTime()
  if (!Number.isFinite(anchor)) return null
  const radius = Math.max(60, Math.abs(Number(item.offsetSeconds) || 0)) * 1000
  return [anchor - radius, anchor + radius]
}

const repairAnomaly = computed(() => {
  const selectedAt = props.process?.timestamp ? parseUtcTs(props.process.timestamp)?.getTime() : null
  if (!Number.isFinite(selectedAt)) return null
  const selectedEnd = selectedAt + Math.max(1, Number(props.process?.durationSeconds) || 1) * 1000
  const overlapping = anomalyItems.value.filter(item => {
    if (item.status !== 'Confirmed') return false
    const bounds = anomalyBounds(item)
    if (!bounds) return false
    const [start, end] = bounds
    return start < selectedEnd && selectedAt < end
      && start < rangeEnd.value.getTime() && rangeStart.value.getTime() < end
  })
  if (!overlapping.length) return null
  return [...overlapping].sort((a, b) => {
    const aTime = parseUtcTs(a.fromWall || a.detectedAt)?.getTime() ?? selectedAt
    const bTime = parseUtcTs(b.fromWall || b.detectedAt)?.getTime() ?? selectedAt
    return Math.abs(aTime - selectedAt) - Math.abs(bTime - selectedAt)
  })[0]
})
const hasAnomalies = computed(() => !!repairAnomaly.value)
const visibleParents = computed(() => (relations.value.parents || (relations.value.parent ? [relations.value.parent] : []))
  .filter(parent => parent.name.toLowerCase() !== processName.value.toLowerCase()))
const rangeStart = computed(() => props.rangeStart || new Date(Date.now() - 24 * 60 * 60 * 1000))
const rangeEnd = computed(() => props.rangeEnd || new Date())
const rangeSummary = computed(() => `${rangeStart.value.toLocaleString()} — ${rangeEnd.value.toLocaleString()}`)

watch(() => props.visible, async value => {
  if (!value) return
  view.value = props.initialView || 'menu'
  message.value = ''
  canonicalTitle.value = props.initialView === 'replace' ? '' : (windowTitle.value || '')
  titleRegex.value = ''
  const initialNames = props.initialTagNames.length ? props.initialTagNames : ['']
  tagDrafts.value = initialNames.map(name => createTagDraft(String(name || '')))
  if (!tagDrafts.value.some(draft => !draft.name)) tagDrafts.value.push(createTagDraft(''))
  hideConfirmed.value = false
  fetchedIcon.value = ''
  await Promise.all([loadRelations(), loadAnomalies(), loadIcon()])
  if (view.value === 'usage') await openUsage()
})

function close() { emit('update:visible', false) }
function goBack() {
  if (props.returnToPopup) {
    emit('return-to-menu')
    close()
  } else {
    view.value = 'menu'
  }
}
function onKeydown(event) {
  if (event.key !== 'Escape' || !props.visible) return
  if (view.value !== 'menu') goBack()
  else close()
}
const drawerRef = ref(null)
useModalFocus(drawerRef, () => props.visible, () => { if (view.value !== 'menu') goBack(); else close() })
function createTagDraft(name = '') {
  const useTitle = props.tagScope === 'process-title'
  return {
    id: ++tagDraftId,
    name,
    weight: 5,
    mode: 'Coexist',
    useTitle,
    titleRegex: useTitle && rawWindowTitle.value ? `(?i)^${escapeRegex(rawWindowTitle.value)}$` : '',
    seedTitle: rawWindowTitle.value || '',
  }
}
function addTagRow() { tagDrafts.value.push(createTagDraft('')) }
function removeTagRow(index) { tagDrafts.value.splice(index, 1) }
function setDraftMode(draft, mode) {
  draft.mode = mode
  if (mode === 'Overwrite') draft.useTitle = true
}

function showMessage(value, type = 'success') {
  message.value = value
  messageType.value = type
}

async function loadRelations() {
  relations.value = { parents: [], children: [] }
  if (!processName.value) return
  try {
    const r = await fetch(`${apiBase}/api/processes/relations?process=${encodeURIComponent(processName.value)}`)
    if (r.ok) relations.value = await r.json()
  } catch { /* process may no longer be running */ }
}

async function loadAnomalies() {
  try {
    const r = await fetch(`${apiBase}/api/time-anomalies?limit=50`)
    if (r.ok) anomalyItems.value = (await r.json()).items || []
  } catch { anomalyItems.value = [] }
}

async function loadIcon() {
  if (props.icon || !processName.value) return
  try {
    const at = rangeEnd.value.toISOString()
    const response = await fetch(`${apiBase}/api/icons/${encodeURIComponent(processName.value)}?at=${encodeURIComponent(at)}`)
    if (!response.ok) return
    const data = await response.json()
    if (data.iconData) fetchedIcon.value = `data:image/png;base64,${data.iconData}`
  } catch { /* fallback initial remains visible */ }
}

async function openUsage() {
  view.value = 'usage'
  usageLoading.value = true
  usageItems.value = []
  const query = new URLSearchParams({
    from: toLocalDatetimeString(rangeStart.value),
    to: toLocalDatetimeString(rangeEnd.value),
    limit: '500',
    process: processName.value,
  })
  try {
    const r = await fetch(`${apiBase}/api/windows/timeline?${query}`)
    if (r.ok) {
      const result = await r.json()
      usageItems.value = result.data || []
    }
  } finally {
    usageLoading.value = false
  }
}

function formatDateTime(value) {
  const date = parseUtcTs(value)
  return date ? date.toLocaleString() : '—'
}

function goHistory(isolateProcess) {
  close()
  router.push({
    path: '/history',
    query: {
      process: processName.value,
      isolate: isolateProcess ? '1' : undefined,
      from: toLocalDatetimeString(rangeStart.value),
      to: toLocalDatetimeString(rangeEnd.value),
    },
  })
}

function isolate() {
  emit('isolate', processName.value)
  close()
}

function selectTime() {
  emit('select-time', { ...props.process, processName: processName.value, timeAnomaly: repairAnomaly.value })
  close()
}

async function getConfig() {
  const r = await fetch(`${apiBase}/api/tags/status`)
  if (!r.ok) throw new Error(`API ${r.status}`)
  return await r.json()
}

async function saveTitleRule() {
  saving.value = true
  message.value = ''
  try {
    const status = await getConfig()
    // The server stores one title rule per process. Replace that exact process
    // entry case-insensitively while leaving every unrelated rule untouched.
    const kept = (status.titleRules?.rules || []).filter(rule =>
      String(rule.process || '').toLowerCase() !== processName.value.toLowerCase())
    kept.push({
      process: processName.value,
      title: null,
      titleRegex: titleRegex.value,
      titleReplacement: canonicalTitle.value.trim(),
      // Real-time rewriting can permanently discard title detail. The quick
      // action stays display-only; the high-risk switch remains in Settings.
      applyOnWrite: false,
    })
    const r = await fetch(`${apiBase}/api/title-rules/save`, {
      method: 'PUT', headers: configWriteHeaders(status.titleRules?.lastWrite), body: JSON.stringify(kept),
    })
    await ensureConfigWriteSucceeded(r)
    showMessage(t('processActions.saved'))
    emit('changed', 'title')
    if (!props.returnToPopup) view.value = 'menu'
  } catch (e) {
    showMessage(t('tags.error.backendUnreachable', { message: e.message }), 'error')
  } finally { saving.value = false }
}

async function saveReplacement() {
  saving.value = true
  message.value = ''
  try {
    const status = await getConfig()
    const kept = (status.titleRules?.rules || []).filter(rule =>
      String(rule.process || '').toLowerCase() !== processName.value.toLowerCase())
    kept.push({
      process: processName.value,
      title: canonicalTitle.value.trim(),
      titleRegex: null,
      titleReplacement: null,
      applyOnWrite: false,
    })
    const r = await fetch(`${apiBase}/api/title-rules/save`, {
      method: 'PUT', headers: configWriteHeaders(status.titleRules?.lastWrite), body: JSON.stringify(kept),
    })
    await ensureConfigWriteSucceeded(r)
    showMessage(t('processActions.saved'))
    emit('changed', 'title')
    if (!props.returnToPopup) view.value = 'menu'
  } catch (e) {
    showMessage(t('tags.error.backendUnreachable', { message: e.message }), 'error')
  } finally { saving.value = false }
}

async function saveTags() {
  saving.value = true
  message.value = ''
  try {
    const status = await getConfig()
    const drafts = tagDrafts.value.filter(draft => draft.name.trim())
    const nextRules = drafts.map(draft => ({
        tag: draft.name.trim(),
        process: processName.value,
        titlePattern: (draft.mode === 'Overwrite' || draft.useTitle) && draft.titleRegex
          ? `regex:${draft.titleRegex}` : null,
        weight: Number(draft.weight) || 0,
        mode: draft.mode,
      }))
    const rules = (status.tags?.rules || []).filter(rule => !nextRules.some(next =>
      next.tag === rule.tag
      && String(rule.process || '').toLowerCase() === processName.value.toLowerCase()
      && String(rule.titlePattern || '') === String(next.titlePattern || '')))
    rules.push(...nextRules)
    const r = await fetch(`${apiBase}/api/tags/save`, {
      method: 'PUT', headers: configWriteHeaders(status.tags?.lastWrite), body: JSON.stringify(rules),
    })
    await ensureConfigWriteSucceeded(r)
    showMessage(t('processActions.saved'))
    emit('changed', 'tags')
    if (!props.returnToPopup) view.value = 'menu'
  } catch (e) {
    showMessage(t('tags.error.backendUnreachable', { message: e.message }), 'error')
  } finally { saving.value = false }
}

async function hideProcess() {
  saving.value = true
  message.value = ''
  try {
    const status = await getConfig()
    const rules = [...(status.tags?.rules || [])]
    const titlePattern = exactTagTitlePattern(props.tagScope === 'process-title' ? 'history' : 'dashboard', rawWindowTitle.value, windowTitle.value)
    const exists = rules.some(rule => rule.tag === '__hidden'
      && isExactTagTarget(rule, processName.value, titlePattern))
    if (!exists) rules.push({ tag: '__hidden', process: processName.value, titlePattern, weight: 100, mode: 'Overwrite' })
    const r = await fetch(`${apiBase}/api/tags/save`, {
      method: 'PUT', headers: configWriteHeaders(status.tags?.lastWrite), body: JSON.stringify(rules),
    })
    await ensureConfigWriteSucceeded(r)
    emit('changed', 'hidden')
    close()
  } catch (e) {
    showMessage(t('tags.error.backendUnreachable', { message: e.message }), 'error')
  } finally { saving.value = false }
}
</script>

<style lang="scss" scoped>
.action-shell {
  position: fixed;
  inset: 0;
  z-index: 2100;
  background: var(--backdrop-scrim);
  backdrop-filter: blur(4px);
  display: flex;
  justify-content: flex-end;
}

.action-drawer {
  position: relative;
  width: min(440px, 100vw);
  height: 100dvh;
  max-height: 100dvh;
  background-color: var(--flyout-bg);
  background-image: var(--card-acrylic-noise, none);
  background-size: 128px 128px;
  backdrop-filter: var(--flyout-blur);
  border-inline-start: var(--flyout-border);
  border-radius: var(--radius-drawer) 0 0 var(--radius-drawer);
  box-shadow: var(--flyout-shadow);
  overflow: hidden;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
}

.origin-line {
  display: none;
}

.drawer-header {
  min-height: 92px;
  padding: 20px 22px;
  border-bottom: 1px solid var(--card-border-color);
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) 36px;
  gap: 14px;
  align-items: center;
}

.process-mark {
  width: 48px;
  height: 48px;
  border-radius: var(--radius-md);
  border: 1px solid color-mix(in oklab, var(--process-color) 35%, transparent);
  background: color-mix(in oklab, var(--process-color) 14%, var(--surface-card));
  display: grid;
  place-items: center;
  color: var(--process-color);
  font: 700 1.1rem var(--ui-font-mono);

  img { width: 28px; height: 28px; object-fit: contain; }
}

.drawer-heading {
  min-width: 0;
  h2 { margin: 2px 0; color: var(--text-color); font: 600 1.1rem var(--ui-font-display); overflow-wrap: anywhere; }
  small { display: block; margin-top: 2px; color: var(--text-color-secondary); font: 500 0.76rem var(--ui-font-mono); overflow-wrap: anywhere; }
}

.drawer-close,
.back-button {
  border: 1px solid var(--control-border);
  border-radius: var(--radius-button);
  background: var(--control-bg);
  color: var(--text-color);
  cursor: pointer;
  transition: background-color var(--motion-fast) var(--motion-standard), border-color var(--motion-fast) var(--motion-standard);
}

.drawer-close { width: 36px; height: 36px; display: grid; place-items: center; }
.drawer-close:hover,
.back-button:hover { background: var(--control-bg-hover); border-color: color-mix(in oklab, var(--primary-color) 45%, var(--control-border)); }

.drawer-content { overflow: auto; overscroll-behavior: contain; padding: 18px 22px 28px; }
.back-button { min-height: 34px; padding: 5px 12px; display: inline-flex; align-items: center; gap: 6px; margin-bottom: 14px; font-weight: 500; font-size: 0.85rem; }

.drawer-message {
  padding: 10px 14px;
  margin-bottom: 14px;
  border-radius: var(--radius-sm);
  border: 1px solid color-mix(in oklab, var(--success-color) 36%, transparent);
  background: color-mix(in oklab, var(--success-color) 12%, var(--surface-card));
  color: var(--text-color);
  &.error {
    border-color: color-mix(in oklab, var(--danger-color) 36%, transparent);
    background: color-mix(in oklab, var(--danger-color) 12%, var(--surface-card));
  }
}

.action-menu { display: grid; gap: 8px; }
.action-menu > button {
  position: relative;
  width: 100%;
  min-height: 52px;
  padding: 10px 14px;
  border: 1px solid var(--card-border-color);
  border-radius: var(--radius-md);
  background: var(--surface-card-control-bg);
  color: var(--text-color);
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) 20px;
  align-items: center;
  gap: 10px;
  text-align: left;
  cursor: pointer;
  transition: border-color var(--motion-fast) var(--motion-standard), background-color var(--motion-fast) var(--motion-standard);

  span { display: grid; }
  b { font-size: 0.92rem; font-weight: 600; }
  &:hover { border-color: color-mix(in oklab, var(--primary-color) 45%, var(--card-border-color)); background: var(--surface-panel-bg); }
  &.danger-action { color: var(--danger-color); border-color: color-mix(in oklab, var(--danger-color) 36%, var(--card-border-color)); }

  &::after {
    content: attr(data-hint);
    position: absolute;
    z-index: 4;
    left: 40px;
    right: 26px;
    top: 4px;
    bottom: 4px;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    background: var(--flyout-bg);
    backdrop-filter: var(--flyout-blur);
    color: var(--text-color-secondary);
    font-size: 0.74rem;
    line-height: 1.35;
    display: flex;
    align-items: center;
    opacity: 0;
    transform: translateX(4px);
    pointer-events: none;
    transition: opacity 120ms ease 0s, transform 120ms ease 0s;
  }
  &:hover::after, &:focus-visible::after { opacity: 1; transform: translateX(0); transition-delay: 2.2s; }
}

.drawer-section { display: grid; gap: 16px; }
.section-kicker { color: var(--text-color-secondary); font-size: 0.74rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; }
.range-summary { color: var(--text-color); font: 600 0.86rem var(--ui-font-mono); }

.usage-list {
  max-height: min(48vh, 420px);
  overflow-y: auto;
  border: 1px solid var(--card-border-color);
  border-radius: var(--radius-md);
  scrollbar-gutter: stable;
}

.usage-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 4px 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--card-border-color);
  color: var(--text-color);

  &:last-child { border-bottom: 0; }
  time { grid-column: 1 / -1; color: var(--text-color-secondary); font-size: 0.74rem; }
  b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
  span { color: var(--primary-color); font: 600 0.82rem var(--ui-font-mono); }
}
.usage-empty { padding: 28px 12px; text-align: center; color: var(--text-color-secondary); }

.relations-card { display: grid; gap: 8px; padding: 12px 14px; border-radius: var(--radius-md); background: var(--surface-panel-bg); border: 1px solid var(--card-border-color); }
.relation-line { display: grid; grid-template-columns: auto 28px minmax(0, 1fr); align-items: center; gap: 7px; font-size: 0.78rem; color: var(--text-color-secondary); }
.relation-line i { height: 1px; background: var(--accent-color); position: relative; }
.relation-line i::after { content: ''; position: absolute; right: 0; top: -3px; border-left: 5px solid var(--accent-color); border-top: 3px solid transparent; border-bottom: 3px solid transparent; }
.relation-line b { color: var(--text-color); overflow-wrap: anywhere; }

.field-block { display: grid; gap: 6px; }
.field-block > label,
.parameter-grid label > span { color: var(--text-color); font-size: 0.84rem; font-weight: 600; }
.readonly-field > div { padding: 10px 12px; border-radius: var(--radius-control); background: var(--surface-panel-bg); border: 1px solid var(--card-border-color); font-family: var(--ui-font-mono); font-size: 0.86rem; }
.action-input {
  width: 100%;
  min-height: 38px;
  border: 1px solid var(--control-border);
  border-bottom-color: var(--control-border-bottom);
  border-radius: var(--radius-control);
  padding: 8px 11px;
  background: var(--input-surface-bg);
  color: var(--text-color);
  font: inherit;
}
.action-input:focus { outline: none; border-color: var(--primary-color); }

.tag-drafts { display: grid; gap: 12px; }
.tag-draft-card { display: grid; gap: 11px; padding: 14px; border: 1px solid var(--card-border-color); border-radius: var(--radius-md); background: var(--surface-card-control-bg); }
.tag-input-row { display: grid; grid-template-columns: 1fr 36px; gap: 8px; }
.tag-row-action {
  border: 1px solid var(--control-border);
  border-radius: var(--radius-button);
  background: var(--control-bg);
  color: var(--text-color);
  cursor: pointer;
  display: grid;
  place-items: center;
  overflow: hidden;
  transition: border-color 140ms ease, color 140ms ease, background-color 140ms ease;
}
.tag-row-action:hover { border-color: var(--primary-color); color: var(--primary-color); background: var(--control-bg-hover); }
.icon-morph-enter-active, .icon-morph-leave-active { transition: opacity 130ms ease, transform 180ms var(--motion-decel); }
.icon-morph-enter-from { opacity: 0; transform: rotate(-90deg) scale(0.55); }
.icon-morph-leave-to { opacity: 0; transform: rotate(90deg) scale(0.55); }

.matcher-details { border: 1px solid var(--card-border-color); border-radius: var(--radius-md); padding: 12px 14px; background: var(--surface-panel-bg); }
.matcher-details summary { cursor: pointer; color: var(--text-color); font-weight: 600; }
.matcher-details[open] summary { margin-bottom: 14px; }
.parameter-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.parameter-grid label { display: grid; gap: 6px; }
.confirm-check { display: flex; align-items: flex-start; gap: 9px; color: var(--text-color); font-size: 0.88rem; }
.confirm-check input { width: 17px; height: 17px; accent-color: var(--primary-color); flex: 0 0 auto; }

.mode-toggle {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 3px;
  gap: 3px;
  min-height: 38px;
  border-radius: var(--radius-button);
  border: 1px solid var(--control-border);
  background: var(--surface-panel-bg);
}
.mode-toggle button { border: 0; border-radius: calc(var(--radius-button) - 2px); background: transparent; color: var(--text-color-secondary); font-weight: 500; cursor: pointer; }
.mode-toggle button.active { background: var(--container-primary-bg); color: var(--on-primary-container); font-weight: 600; }
.title-match-toggle {
  justify-self: start;
  min-height: 32px;
  padding: 5px 10px;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-button);
  background: var(--control-bg);
  color: var(--text-color-secondary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
.draft-matcher { display: grid; gap: 9px; padding-top: 10px; border-top: 1px solid var(--card-border-color); }
.draft-matcher-title { display: flex; align-items: center; justify-content: space-between; color: var(--text-color); font-size: 0.82rem; font-weight: 600; }
.draft-matcher-title button { width: 28px; height: 28px; border: 1px solid var(--control-border); border-radius: var(--radius-button); background: var(--control-bg); color: var(--text-color); display: grid; place-items: center; cursor: pointer; }
.draft-error { color: var(--danger-color); font-size: 0.76rem; }

.primary-action,
.secondary-action,
.danger-confirm {
  min-height: 40px;
  border-radius: var(--radius-button);
  border: 1px solid transparent;
  padding: 8px 18px;
  background: var(--primary-color);
  color: var(--on-primary);
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  transition: background-color var(--motion-fast) var(--motion-standard), transform 100ms ease;
}
.secondary-action { background: var(--control-bg); border-color: var(--control-border); color: var(--text-color); }
.danger-confirm { background: var(--danger-color); color: var(--on-danger, #ffffff); }
.primary-action:disabled,
.danger-confirm:disabled { opacity: 0.45; cursor: not-allowed; }

.time-state,
.danger-warning {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr);
  gap: 12px;
  padding: 16px;
  border-radius: var(--radius-md);
  border: 1px solid color-mix(in oklab, var(--warning-color) 40%, transparent);
  background: color-mix(in oklab, var(--warning-color) 10%, var(--surface-card));
  color: var(--warning-color);
}
.time-state.clear {
  border-color: color-mix(in oklab, var(--success-color) 40%, transparent);
  background: color-mix(in oklab, var(--success-color) 10%, var(--surface-card));
  color: var(--success-color);
}
.time-state b,
.danger-warning b { display: block; margin-bottom: 4px; color: var(--text-color); }
.time-state p,
.danger-warning p { color: var(--text-color-secondary); line-height: 1.5; font-size: 0.85rem; }
.danger-warning {
  border-color: color-mix(in oklab, var(--danger-color) 40%, transparent);
  color: var(--danger-color);
  background: color-mix(in oklab, var(--danger-color) 10%, var(--surface-card));
}

.drawer-fade-enter-active,
.drawer-fade-leave-active { transition: background-color 220ms ease; }
.drawer-fade-enter-active .action-drawer,
.drawer-fade-leave-active .action-drawer { transition: transform 260ms var(--motion-decel); }
.drawer-fade-enter-from,
.drawer-fade-leave-to { background: transparent; }
.drawer-fade-enter-from .action-drawer,
.drawer-fade-leave-to .action-drawer { transform: translateX(104%); }

@media (max-width: 600px) {
  .action-drawer { width: 100vw; border-inline-start: 0; border-radius: 0; }
  .parameter-grid { grid-template-columns: 1fr; }
}

@media (prefers-reduced-motion: reduce) {
  .drawer-fade-enter-active,
  .drawer-fade-leave-active,
  .drawer-fade-enter-active .action-drawer,
  .drawer-fade-leave-active .action-drawer { transition: none; }
}
</style>
