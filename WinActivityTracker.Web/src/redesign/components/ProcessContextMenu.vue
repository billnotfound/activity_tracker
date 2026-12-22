<template>
  <Teleport to="body">
    <Transition name="context-menu">
    <div v-if="visible" class="context-layer" @pointerdown.self="close">
      <div ref="contextAnchorRef" class="context-anchor" :style="positionStyle">
        <div class="context-line" aria-hidden="true"></div>
        <div class="context-panel" :class="{ editing: inlineAction }" role="menu" :aria-label="processName">
          <Transition name="menu-swap" mode="out-in">
            <form v-if="inlineAction === 'replace'" key="replace" class="inline-replace" :aria-busy="replaceState === 'loading'" @submit.prevent="submitReplacement">
              <input ref="replacementInputRef" v-model="replacement" type="text" :placeholder="t('processActions.replaceWith')" :disabled="replaceState === 'loading'" />
              <button type="submit" :disabled="!replacement.trim() || replaceState === 'loading' || replaceState === 'saving'" :aria-label="t('common.save')">
                <Transition name="icon-swap" mode="out-in">
                  <Check v-if="replaceState === 'saved'" key="saved" :size="18" />
                  <LoaderCircle v-else-if="replaceState === 'loading' || replaceState === 'saving'" key="loading" :size="18" class="spin" />
                  <ArrowRight v-else key="submit" :size="18" />
                </Transition>
              </button>
              <small v-if="inlineError" class="inline-error">{{ inlineError }}</small>
            </form>
            <div v-else-if="inlineAction === 'tags'" key="tags" class="tag-quick-picker">
              <div v-if="titleScope && processTags.length" class="tag-match-info">
                <strong>{{ t('processActions.parentTags') }}</strong>
                <span>{{ processTags.join(' · ') }}</span>
              </div>
              <div v-if="matchedTags.length" class="tag-match-info">
                <strong>{{ t('processActions.matchedTags') }}</strong>
                <span>{{ matchedTags.join(' · ') }}</span>
              </div>
              <div class="tag-chip-list" :aria-busy="tagLoading">
                <button
                  v-for="tag in availableTags"
                  :key="tag"
                  type="button"
                  class="tag-chip"
                  :class="{ selected: selectedTags.includes(tag), inherited: titleScope && processTags.includes(tag) && matchedTags.includes(tag) }"
                  :title="tag"
                  @click="toggleTag(tag)"
                >
                  <span class="tag-check-slot" aria-hidden="true">
                    <Transition name="tag-check">
                      <Check v-if="selectedTags.includes(tag)" :size="13" />
                    </Transition>
                  </span>
                  <span class="tag-chip-label">{{ tag }}</span>
                </button>
              </div>
              <div class="tag-picker-actions">
                <button type="button" class="new-tag-button" :aria-label="t('tags.addRule')" @click="startNewTag"><Plus :size="18" /></button>
                <button type="button" class="apply-tags-button" :disabled="(!selectedTags.length && !existingExactTags.length) || tagState === 'saving'" :aria-label="t('common.save')" @click="submitQuickTags">
                  <Transition name="icon-swap" mode="out-in">
                    <Check v-if="tagState === 'saved'" key="saved" :size="18" />
                    <LoaderCircle v-else-if="tagState === 'saving'" key="saving" :size="18" class="spin" />
                    <ArrowRight v-else key="submit" :size="18" />
                  </Transition>
                </button>
              </div>
              <small v-if="inlineError" class="inline-error">{{ inlineError }}</small>
            </div>
            <div v-else key="items" class="context-items">
              <button
                v-for="item in items"
                :key="item.action"
                type="button"
                role="menuitem"
                :class="{ danger: item.action === 'hide' }"
                :data-hint="item.hint"
                @click="choose(item.action)"
              >
                <component :is="item.icon" :size="17" />
                <span>{{ item.label }}</span>
              </button>
            </div>
          </Transition>
        </div>
      </div>
    </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowRight, CaseUpper, Check, Clock3, EyeOff, Focus, ListTree, LoaderCircle, Plus, Tags, Type } from '@lucide/vue'
import { useI18n } from '../../i18n/index.js'
import { exactTagTitlePattern, isExactTagTarget } from '../../utils/tagRules.js'
import { useFloatingMenuDismiss } from '../../composables/useFloatingMenuDismiss.js'
import { configWriteHeaders, ensureConfigWriteSucceeded } from '../../utils/configVersion.js'

const props = defineProps({
  visible: { type: Boolean, default: false },
  page: { type: String, default: 'history' },
  processName: { type: String, default: '' },
  windowTitle: { type: String, default: '' },
  rawWindowTitle: { type: String, default: '' },
  titleScope: { type: Boolean, default: false },
  x: { type: Number, default: 0 },
  y: { type: Number, default: 0 },
  replaceHandler: { type: Function, default: null },
})
const emit = defineEmits(['update:visible', 'choose', 'create-tag', 'tags-saved'])
const { t } = useI18n()
const inlineAction = ref('')
const replacement = ref('')
const replaceState = ref('idle')
const replacementInputRef = ref(null)
const contextAnchorRef = ref(null)
const availableTags = ref([])
const selectedTags = ref([])
const tagState = ref('idle')
const tagLoading = ref(false)
const tagRules = ref([])
const tagRulesLastWrite = ref('')
const inlineError = ref('')
const processHasTagRule = ref(false)
const existingExactTags = ref([])
const processTags = ref([])
const matchedTags = ref([])
let targetRevision = 0

const items = computed(() => {
  const overview = { action: 'overview', icon: Clock3, label: t('usage.title'), hint: t('usage.menuHelp') }
  if (props.page === 'dashboard') return [overview,
      { action: 'replace', icon: Type, label: t('processActions.replace'), hint: t('processActions.replaceHelp') },
      { action: 'usage', icon: ListTree, label: t('processActions.usage'), hint: t('processActions.usageHelp') },
      { action: 'tag', icon: Tags, label: t('processActions.addTag'), hint: t('processActions.addTagHelp') },
      { action: 'hide', icon: EyeOff, label: t(props.titleScope ? 'processActions.hideTitle' : 'processActions.hide'), hint: t('processActions.hideHelp') },
    ]
  if (props.page === 'title') return [overview,
    { action: 'isolate', icon: Focus, label: t('processActions.onlyProcess'), hint: t('processActions.onlyProcessHelp') },
    { action: 'normalize', icon: CaseUpper, label: t('processActions.normalize'), hint: t('processActions.normalizeHelp') },
    { action: 'tag', icon: Tags, label: t('processActions.addTag'), hint: t('processActions.addTagHelp') },
    { action: 'hide', icon: EyeOff, label: t(props.titleScope ? 'processActions.hideTitle' : 'processActions.hide'), hint: t('processActions.hideHelp') },
  ]
  return [overview,
      { action: 'isolate', icon: Focus, label: t('processActions.onlyProcess'), hint: t('processActions.onlyProcessHelp') },
      { action: 'normalize', icon: CaseUpper, label: t('processActions.normalize'), hint: t('processActions.normalizeHelp') },
      { action: 'time', icon: Clock3, label: t('processActions.time'), hint: t('processActions.timeSelectHelp') },
      { action: 'tag', icon: Tags, label: t('processActions.addTag'), hint: t('processActions.addTagHelp') },
      { action: 'hide', icon: EyeOff, label: t(props.titleScope ? 'processActions.hideTitle' : 'processActions.hide'), hint: t('processActions.hideHelp') },
    ]
})

const positionStyle = computed(() => {
  const width = 238
  const height = items.value.length * 44 + 32
  const left = Math.max(10, Math.min(props.x + 12, window.innerWidth - width - 10))
  const top = Math.max(10, Math.min(props.y - 8, window.innerHeight - height - 10))
  return { left: `${left}px`, top: `${top}px` }
})

function close() { emit('update:visible', false) }
async function choose(action) {
  if (props.page === 'dashboard' && action === 'replace') {
    await openReplacementEditor()
    return
  }
  if (action === 'tag') {
    if (props.page === 'history' && !props.titleScope) {
      emit('create-tag', [''])
      close()
      return
    }
    openTagPicker()
    return
  }
  emit('choose', action)
  close()
}
async function openReplacementEditor() {
  inlineError.value = ''
  inlineAction.value = 'replace'
  replacement.value = ''
  replaceState.value = 'loading'
  try {
    const response = await fetch('/api/tags/status')
    if (response.ok) {
      const status = await response.json()
      const processRules = (status.titleRules?.rules || []).filter(rule =>
        String(rule.process || '').toLowerCase() === props.processName.toLowerCase())
      const currentRule = processRules.find(rule => String(rule.title || '').trim())
        || processRules.find(rule => String(rule.titleReplacement || '').trim())
      replacement.value = String(currentRule?.title || currentRule?.titleReplacement || '')
    }
  } catch {
    // Keep the quick editor usable when the configuration status request is unavailable.
  } finally {
    replaceState.value = 'idle'
    await nextTick()
    replacementInputRef.value?.focus()
    replacementInputRef.value?.select()
  }
}
async function openTagPicker() {
  const revision = targetRevision
  inlineError.value = ''
  inlineAction.value = 'tags'
  selectedTags.value = []
  existingExactTags.value = []
  availableTags.value = []
  tagRules.value = []
  tagState.value = 'idle'
  tagLoading.value = true
  try {
    const query = new URLSearchParams({ process: props.processName })
    if (props.titleScope) query.set('title', props.rawWindowTitle || props.windowTitle)
    const response = await fetch(`/api/tags/status?${query}`)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const status = await response.json()
    if (revision !== targetRevision || !props.visible) return
    processTags.value = status.processTags || []
    matchedTags.value = status.matchedTags || []
    tagRules.value = status.tags?.rules || []
    tagRulesLastWrite.value = status.tags?.lastWrite || ''
    availableTags.value = [...new Set(tagRules.value
      .map(rule => rule.tag)
      .filter(tag => tag && !tag.startsWith('_')))].sort((a, b) => a.localeCompare(b))
    existingExactTags.value = availableTags.value.filter(tag => tagRules.value.some(rule =>
      rule.tag === tag && isExactTargetRule(rule)))
    selectedTags.value = [...existingExactTags.value]
    processHasTagRule.value = tagRules.value.some(rule =>
      String(rule.process || '').toLowerCase() === props.processName.toLowerCase()
      && rule.tag && !rule.tag.startsWith('_'))
  } catch (error) {
    if (revision === targetRevision) inlineError.value = t('settings.operationFailed', { message: error.message })
  } finally {
    if (revision === targetRevision) tagLoading.value = false
  }
}
function toggleTag(tag) {
  selectedTags.value = selectedTags.value.includes(tag)
    ? selectedTags.value.filter(value => value !== tag)
    : [...selectedTags.value, tag]
}
function targetTitlePattern() {
  return exactTagTitlePattern(props.titleScope ? 'history' : 'dashboard',
    props.rawWindowTitle, props.windowTitle)
}
function isExactTargetRule(rule) {
  return isExactTagTarget(rule, props.processName, targetTitlePattern())
}
async function submitQuickTags() {
  if (!selectedTags.value.length && !existingExactTags.value.length) return
  tagState.value = 'saving'
  try {
    const stillSelected = new Set(selectedTags.value)
    const previouslySelected = new Set(existingExactTags.value)
    const rules = tagRules.value.filter(rule => !(
      previouslySelected.has(rule.tag)
      && !stillSelected.has(rule.tag)
      && isExactTargetRule(rule)))
    const titlePattern = targetTitlePattern()
    for (const tag of selectedTags.value) {
      if (previouslySelected.has(tag)) continue
      const tagDefaults = tagRules.value.filter(rule => rule.tag === tag)
      const weight = tagDefaults.length ? Math.max(...tagDefaults.map(rule => Number(rule.weight) || 0)) : 5
      rules.push({
        tag,
        process: props.processName,
        titlePattern,
        weight,
        mode: props.page !== 'dashboard' && selectedTags.value.length === 1 && !processHasTagRule.value
          ? 'Overwrite' : 'Coexist',
      })
    }
    const response = await fetch('/api/tags/save', {
      method: 'PUT', headers: configWriteHeaders(tagRulesLastWrite.value), body: JSON.stringify(rules),
    })
    await ensureConfigWriteSucceeded(response)
    tagState.value = 'saved'
    emit('tags-saved')
    setTimeout(close, 520)
  } catch (error) {
    inlineError.value = error.message
    tagState.value = 'idle'
  }
}
function startNewTag() {
  emit('create-tag', [...selectedTags.value])
  close()
}
async function submitReplacement() {
  if (!replacement.value.trim() || !props.replaceHandler) return
  replaceState.value = 'saving'
  try {
    await props.replaceHandler(replacement.value.trim())
    replaceState.value = 'saved'
    setTimeout(close, 520)
  } catch (error) {
    inlineError.value = error.message
    replaceState.value = 'idle'
  }
}
function handleEscape() {
  if (inlineAction.value) inlineAction.value = ''
  else close()
}
watch([() => props.visible, () => props.processName, () => props.rawWindowTitle, () => props.titleScope], ([visible]) => {
  targetRevision++
  if (!visible) return
  inlineAction.value = ''
  replaceState.value = 'idle'
  selectedTags.value = []
  existingExactTags.value = []
  tagRulesLastWrite.value = ''
  inlineError.value = ''
  tagState.value = 'idle'
  processTags.value = []
  matchedTags.value = []
})
useFloatingMenuDismiss({
  rootRef: contextAnchorRef,
  isVisible: () => props.visible,
  onEscape: handleEscape,
  onClose: close,
})
</script>

<style lang="scss" scoped>
.tag-match-info { display: grid; gap: 3px; font-size: 0.74rem; line-height: 1.4; padding: 2px 4px; }
.tag-match-info strong { color: var(--text-color-secondary); }
.tag-chip.inherited:not(.selected) { border-color: color-mix(in oklab, var(--secondary-color) 55%, transparent); }
.context-layer { position: fixed; inset: 0; z-index: 10000020; pointer-events: none; }
.context-anchor { position: fixed; width: 248px; pointer-events: auto; }
.context-line { display: none; }
.context-panel {
  border: var(--flyout-border);
  border-radius: var(--radius-md);
  background-color: var(--flyout-bg);
  background-image: var(--card-acrylic-noise, none);
  background-size: 128px 128px;
  backdrop-filter: var(--flyout-blur);
  box-shadow: var(--flyout-shadow);
  padding: 6px;
  transform-origin: top left;
  animation: frameDrop 160ms var(--motion-decel) both;
  font-family: inherit;
}
.context-panel button,
.context-panel input { font: inherit; }
.context-items { display: grid; gap: 2px; }
.context-items > button {
  position: relative;
  width: 100%;
  min-height: 36px;
  padding: 7px 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-color);
  display: grid;
  grid-template-columns: 22px 1fr;
  align-items: center;
  gap: 8px;
  text-align: left;
  font-weight: 500;
  font-size: 0.88rem;
  cursor: pointer;
  overflow: hidden;
  transition: background-color var(--motion-fast) var(--motion-standard), color var(--motion-fast) var(--motion-standard);

  &:hover, &:focus-visible { background: var(--state-hover); outline: none; }
  &.danger { color: var(--danger-color); }
  &::after {
    content: attr(data-hint);
    position: absolute;
    inset: 2px 4px 2px 32px;
    padding-inline: 8px;
    border-radius: var(--radius-xs);
    background: var(--flyout-bg);
    backdrop-filter: var(--flyout-blur);
    color: var(--text-color-secondary);
    display: flex;
    align-items: center;
    font-size: 0.72rem;
    line-height: 1.25;
    opacity: 0;
    transform: translateX(4px);
    pointer-events: none;
    transition: opacity 120ms ease, transform 150ms ease;
  }
  &:hover::after, &:focus-visible::after { opacity: 1; transform: translateX(0); transition-delay: 2.2s; }
}

.inline-replace { display: grid; grid-template-columns: minmax(0, 1fr) 36px; gap: 6px; padding: 2px; animation: inlineReveal 150ms ease both; }
.inline-replace input {
  min-width: 0;
  height: 36px;
  padding: 6px 10px;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-control);
  background: var(--input-surface-bg);
  color: var(--text-color);
}
.inline-replace input:focus { outline: none; border-color: var(--primary-color); }
.inline-replace button {
  border: 1px solid var(--control-border);
  border-radius: var(--radius-button);
  background: var(--primary-color);
  color: var(--on-primary);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.inline-replace button:disabled { opacity: 0.45; cursor: not-allowed; }
.inline-error { grid-column: 1 / -1; color: var(--danger-color); font-size: 0.74rem; line-height: 1.3; }
.tag-quick-picker { display: grid; gap: 6px; padding: 2px; animation: inlineReveal 150ms ease both; }
.tag-chip-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; max-height: 164px; overflow-y: auto; overflow-x: hidden; scrollbar-gutter: stable; padding: 2px; }
.tag-chip {
  position: relative;
  min-width: 0;
  min-height: 30px;
  padding: 4px 8px;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-chip);
  background: var(--control-bg);
  color: var(--text-color);
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr);
  align-items: center;
  gap: 4px;
  cursor: pointer;
  font-size: 0.78rem;
  text-align: left;
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}
.tag-chip:hover { border-color: var(--primary-color); background: var(--control-bg-hover); }
.tag-chip.selected {
  border-color: color-mix(in oklab, var(--primary-color) 48%, transparent);
  background: var(--container-primary-bg);
  color: var(--on-primary-container);
  font-weight: 600;
}
.tag-chip-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag-check-slot { width: 14px; height: 14px; display: grid; place-items: center; }
.tag-check-enter-active, .tag-check-leave-active { transition: opacity 120ms ease, transform 160ms var(--motion-decel), width 160ms ease; }
.tag-check-enter-from, .tag-check-leave-to { opacity: 0; transform: rotate(-45deg) scale(0.5); width: 0; }
.tag-picker-actions { display: grid; grid-template-columns: 36px 1fr; gap: 6px; border-top: 1px solid var(--card-border-color); padding-top: 6px; }
.new-tag-button, .apply-tags-button {
  min-height: 34px;
  border-radius: var(--radius-button);
  border: 1px solid var(--control-border);
  background: var(--control-bg);
  color: var(--text-color);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.apply-tags-button { border-color: transparent; background: var(--primary-color); color: var(--on-primary); font-weight: 500; }
.apply-tags-button:disabled { opacity: 0.45; cursor: not-allowed; }
.spin { animation: spin 700ms linear infinite; }
.menu-swap-enter-active, .menu-swap-leave-active { transition: opacity 120ms ease, transform 140ms ease; }
.menu-swap-enter-from { opacity: 0; transform: scale(0.96); }
.menu-swap-leave-to { opacity: 0; transform: scale(0.96); }
.icon-swap-enter-active, .icon-swap-leave-active { transition: opacity 100ms ease, transform 140ms ease; }
.icon-swap-enter-from { opacity: 0; transform: rotate(-45deg) scale(0.65); }
.icon-swap-leave-to { opacity: 0; transform: rotate(45deg) scale(0.65); }
@keyframes frameDrop { from { opacity: 0; transform: translateY(-6px) scale(0.96); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes inlineReveal { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
@keyframes spin { to { transform: rotate(360deg); } }
.context-menu-leave-active { pointer-events: none; transition: opacity 120ms ease; }
.context-menu-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .context-panel, .inline-replace { animation: none; opacity: 1; transform: none; } }
</style>
