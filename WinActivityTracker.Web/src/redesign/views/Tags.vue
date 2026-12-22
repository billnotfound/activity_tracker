<!--
  Tags view — tag rules & title normalization rules editor with collapse and filtering
-->
<template>
  <div ref="rootRef" class="tags-page" :class="{ embedded }">
    <h2 v-if="!embedded" class="page-title">{{ t('tags.pageTitle') }}</h2>

    <div v-if="tagsConflict || titleConflict" class="ui-notice warning" role="alert">
      {{ t('tags.externalChange') }}
      <button type="button" class="p-button p-button-secondary" @click="reloadRules">{{ t('tags.reload') }}</button>
    </div>
    <!-- Alerts -->
    <div v-if="tagError" class="alert-banner error mb-3">
      <strong>{{ t('tags.tagsError') }}</strong> {{ tagError }}
    </div>
    <div v-if="savedMsg" class="alert-banner success mb-3">
      {{ savedMsg }}
      <button type="button" class="close-btn" @click="savedMsg = ''" :aria-label="t('common.close')"><X :size="16" /></button>
    </div>
    <div v-if="saveError" class="alert-banner error mb-3">
      {{ saveError }}
      <button type="button" class="close-btn" @click="saveError = ''" :aria-label="t('common.close')"><X :size="16" /></button>
    </div>

    <!-- Tag rules card -->
    <MemphisCard class="rules-card" :class="{ 'is-collapsed': tagsCollapsed }">
      <div class="card-header-row">
        <button
          type="button"
          class="collapse-trigger"
          :aria-expanded="!tagsCollapsed"
          aria-controls="tag-rules-panel"
          :title="tagsCollapsed ? t('tags.expand') : t('tags.collapse')"
          @click="tagsCollapsed = !tagsCollapsed"
        >
          <ChevronDown :size="18" class="collapse-chevron" :class="{ collapsed: tagsCollapsed }" aria-hidden="true" />
          <h3 class="card-title">
            {{ t('tags.card.ruleList', { count: rules.length }) }}
          </h3>
          <span v-if="hasTagFilter" class="filter-count-pill">
            {{ t('tags.filter.matchedCount', { shown: filteredRules.length, total: rules.length }) }}
          </span>
          <small v-if="newCount" class="unsaved-count">
            {{ t('tags.unsavedCount', { count: newCount }) }}
          </small>
        </button>
        <div class="actions">
          <button type="button" class="icon-btn secondary" @click="addRule()" :title="t('tags.addRule')" :aria-label="t('tags.addRule')">
            <Plus :size="18" />
          </button>
          <button
            type="button"
            class="icon-btn primary"
            @click="saveRules"
            :disabled="saving || (!newCount && !tagsDirty)"
            :title="saving ? t('common.saving') : t('common.save')"
            :aria-label="t('common.save')"
          >
            <Save :size="18" :class="{ spin: saving }" />
          </button>
        </div>
      </div>

      <div id="tag-rules-panel" class="collapsible-body" :class="{ collapsed: tagsCollapsed }" :aria-hidden="tagsCollapsed" :inert="tagsCollapsed">
        <div class="collapsible-inner">
          <!-- Tag filter & grouping bar -->
          <div class="rules-filter-bar">
            <div class="filter-search-box">
              <Search :size="15" class="filter-search-icon" aria-hidden="true" />
              <input
                v-model="tagQuery"
                type="text"
                class="memphis-input compact filter-search-input"
                :placeholder="t('tags.filter.searchPlaceholder')"
                :aria-label="t('tags.filter.searchPlaceholder')"
              />
              <button
                v-if="tagQuery"
                type="button"
                class="filter-input-clear"
                :aria-label="t('tags.filter.clear')"
                @click="tagQuery = ''"
              >
                <X :size="14" />
              </button>
            </div>

            <UiSelect
              v-model="tagFilterTag"
              :options="tagFilterSelectOptions"
              :aria-label="t('tags.filter.allTags')"
              size="sm"
              class="filter-select"
            />

            <span class="filter-segmented" role="group" :aria-label="t('tags.column.mode')">
              <button
                type="button"
                :class="{ active: tagFilterMode === '' }"
                :aria-pressed="tagFilterMode === ''"
                @click="tagFilterMode = ''"
              >
                {{ t('tags.filter.allModes') }}
              </button>
              <button
                v-for="m in modes"
                :key="m.v"
                type="button"
                :class="{ active: tagFilterMode === m.v }"
                :aria-pressed="tagFilterMode === m.v"
                @click="tagFilterMode = m.v"
              >
                {{ m.label }}
              </button>
            </span>

            <button
              type="button"
              class="filter-toggle-btn"
              :class="{ active: groupByTag }"
              :aria-pressed="groupByTag"
              @click="toggleGroupByTag"
            >
              <Layers :size="15" aria-hidden="true" />
              <span>{{ t('tags.filter.groupByTag') }}</span>
            </button>

            <button
              v-if="groupByTag && groupedRules.length > 1"
              type="button"
              class="filter-toggle-btn"
              @click="toggleAllTagGroups"
            >
              <span>{{ allTagGroupsCollapsed ? t('tags.expandAllGroups') : t('tags.collapseAllGroups') }}</span>
            </button>

            <button
              v-if="hasTagFilter"
              type="button"
              class="filter-reset-btn"
              @click="clearTagFilters"
            >
              <RotateCcw :size="14" aria-hidden="true" />
              <span>{{ t('tags.filter.clear') }}</span>
            </button>
          </div>

          <!-- Grouped collapsible tag list -->
          <div v-if="groupByTag" class="tag-groups-list">
            <div v-if="!groupedRules.length" class="empty-state">
              <p>{{ rules.length ? t('tags.filter.noMatch') : t('tags.noRules') }}</p>
              <button v-if="rules.length && hasTagFilter" type="button" class="filter-reset-btn inline-reset" @click="clearTagFilters">
                <RotateCcw :size="14" aria-hidden="true" />
                <span>{{ t('tags.filter.clear') }}</span>
              </button>
            </div>

            <section
              v-for="group in groupedRules"
              :key="group.key"
              class="tag-group-section"
              :class="{ 'is-collapsed': isTagGroupCollapsed(group.key) }"
            >
              <div class="tag-group-header">
                <button
                  type="button"
                  class="tag-group-toggle"
                  :aria-expanded="!isTagGroupCollapsed(group.key)"
                  @click="toggleTagGroup(group.key)"
                >
                  <ChevronDown
                    :size="15"
                    class="collapse-chevron"
                    :class="{ collapsed: isTagGroupCollapsed(group.key) }"
                    aria-hidden="true"
                  />
                  <span class="tag-group-name">{{ group.label }}</span>
                  <span class="tag-group-badge">{{ t('tags.group.count', { count: group.rows.length }) }}</span>
                  <span v-if="group.unsavedCount" class="tag-group-unsaved">
                    {{ t('tags.unsavedCount', { count: group.unsavedCount }) }}
                  </span>
                </button>
                <button
                  type="button"
                  class="tag-group-add"
                  :title="t('tags.group.addRuleToTag')"
                  :aria-label="t('tags.group.addRuleToTag')"
                  @click.stop="addRule(group.rawTag)"
                >
                  <Plus :size="15" />
                </button>
              </div>

              <div class="collapsible-body" :class="{ collapsed: isTagGroupCollapsed(group.key) }" :aria-hidden="isTagGroupCollapsed(group.key)" :inert="isTagGroupCollapsed(group.key)">
                <div class="collapsible-inner">
                  <div class="rules-table-wrap group-table-wrap">
                    <table class="rules-table">
                      <thead>
                        <tr>
                          <th style="min-width: 120px">{{ t('tags.column.tag') }}</th>
                          <th style="min-width: 150px">{{ t('tags.column.process') }}</th>
                          <th style="min-width: 180px">{{ t('tags.column.titlePattern') }}</th>
                          <th style="width: 100px">{{ t('tags.column.weight') }}</th>
                          <th style="width: 170px">{{ t('tags.column.mode') }}</th>
                          <th style="width: 60px"></th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="data in group.rows" :key="data._uid" :class="rowClass(data)">
                          <td>
                            <input
                              v-model="data.tag"
                              :data-rule-uid="data._uid"
                              class="memphis-input compact"
                              :placeholder="t('tags.placeholder.tag')"
                              @focus="pinTagRow(data)"
                              @input="markDirty(data)"
                              @blur="syncGroupTag(data)"
                            />
                          </td>
                          <td>
                            <input
                              v-model="data.process"
                              class="memphis-input compact mono"
                              :placeholder="t('tags.placeholder.any')"
                              @focus="pinTagRow(data)"
                              @input="markDirty(data)"
                            />
                          </td>
                          <td>
                            <input
                              v-model="data.titlePattern"
                              class="memphis-input compact mono"
                              :placeholder="t('tags.placeholder.any')"
                              @focus="pinTagRow(data)"
                              @input="markDirty(data)"
                            />
                          </td>
                          <td>
                            <input
                              v-model.number="data.weight"
                              type="number"
                              class="memphis-input compact mono"
                              @focus="pinTagRow(data)"
                              @input="markDirty(data)"
                            />
                          </td>
                          <td>
                            <span class="table-mode-toggle" role="group">
                              <button
                                v-for="m in modes"
                                :key="m.v"
                                type="button"
                                :class="{ active: data.mode === m.v }"
                                :aria-pressed="data.mode === m.v"
                                @click="pinTagRow(data); data.mode = m.v; markDirty(data)"
                              >
                                {{ m.label }}
                              </button>
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              class="icon-btn danger"
                              @click="removeRule(data)"
                              :title="t('common.delete')"
                              :aria-label="t('common.delete')"
                            >
                              <Trash2 :size="18" />
                            </button>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </section>
          </div>

          <!-- Default flat rules table -->
          <div v-else class="rules-table-wrap">
            <table class="rules-table">
              <thead>
                <tr>
                  <th style="min-width: 120px">{{ t('tags.column.tag') }}</th>
                  <th style="min-width: 150px">{{ t('tags.column.process') }}</th>
                  <th style="min-width: 180px">{{ t('tags.column.titlePattern') }}</th>
                  <th style="width: 100px">{{ t('tags.column.weight') }}</th>
                  <th style="width: 170px">{{ t('tags.column.mode') }}</th>
                  <th style="width: 60px"></th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="!filteredRules.length">
                  <td colspan="6">
                    <div class="empty-state">
                      <p>{{ rules.length ? t('tags.filter.noMatch') : t('tags.noRules') }}</p>
                      <button v-if="rules.length && hasTagFilter" type="button" class="filter-reset-btn inline-reset" @click="clearTagFilters">
                        <RotateCcw :size="14" aria-hidden="true" />
                        <span>{{ t('tags.filter.clear') }}</span>
                      </button>
                    </div>
                  </td>
                </tr>
                <tr v-for="data in filteredRules" :key="data._uid" :class="rowClass(data)">
                  <td>
                    <input
                      v-model="data.tag"
                      :data-rule-uid="data._uid"
                      class="memphis-input compact"
                      :placeholder="t('tags.placeholder.tag')"
                      @focus="pinTagRow(data)"
                      @input="markDirty(data)"
                    />
                  </td>
                  <td>
                    <input
                      v-model="data.process"
                      class="memphis-input compact mono"
                      :placeholder="t('tags.placeholder.any')"
                      @focus="pinTagRow(data)"
                      @input="markDirty(data)"
                    />
                  </td>
                  <td>
                    <input
                      v-model="data.titlePattern"
                      class="memphis-input compact mono"
                      :placeholder="t('tags.placeholder.any')"
                      @focus="pinTagRow(data)"
                      @input="markDirty(data)"
                    />
                  </td>
                  <td>
                    <input
                      v-model.number="data.weight"
                      type="number"
                      class="memphis-input compact mono"
                      @focus="pinTagRow(data)"
                      @input="markDirty(data)"
                    />
                  </td>
                  <td>
                    <span class="table-mode-toggle" role="group">
                      <button
                        v-for="m in modes"
                        :key="m.v"
                        type="button"
                        :class="{ active: data.mode === m.v }"
                        :aria-pressed="data.mode === m.v"
                        @click="pinTagRow(data); data.mode = m.v; markDirty(data)"
                      >
                        {{ m.label }}
                      </button>
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      class="icon-btn danger"
                      @click="removeRule(data)"
                      :title="t('common.delete')"
                      :aria-label="t('common.delete')"
                    >
                      <Trash2 :size="18" />
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </MemphisCard>

    <!-- Title rules card -->
    <MemphisCard class="rules-card title-rules-card" :class="{ 'is-collapsed': titleCollapsed }">
      <div class="card-header-row">
        <button
          type="button"
          class="collapse-trigger"
          :aria-expanded="!titleCollapsed"
          aria-controls="title-rules-panel"
          :title="titleCollapsed ? t('tags.expand') : t('tags.collapse')"
          @click="titleCollapsed = !titleCollapsed"
        >
          <ChevronDown :size="18" class="collapse-chevron" :class="{ collapsed: titleCollapsed }" aria-hidden="true" />
          <h3 class="card-title">
            {{ t('tags.card.titleRuleList', { count: titleRules.length }) }}
          </h3>
          <span v-if="hasTitleFilter" class="filter-count-pill">
            {{ t('tags.filter.matchedCount', { shown: filteredTitleRules.length, total: titleRules.length }) }}
          </span>
          <small v-if="newTitleCount" class="unsaved-count">
            {{ t('tags.unsavedCount', { count: newTitleCount }) }}
          </small>
        </button>
        <div class="actions">
          <button type="button" class="icon-btn secondary" @click="addTitleRule" :title="t('tags.titleRule.addRule')" :aria-label="t('tags.titleRule.addRule')">
            <Plus :size="18" />
          </button>
          <button
            type="button"
            class="icon-btn primary"
            @click="saveTitleRules"
            :disabled="titleSaving || (!newTitleCount && !titleDirty)"
            :title="titleSaving ? t('common.saving') : t('common.save')"
            :aria-label="t('common.save')"
          >
            <Save :size="18" :class="{ spin: titleSaving }" />
          </button>
          <button
            type="button"
            class="icon-btn secondary"
            @click="normalizeDb"
            :disabled="titleNormalizing"
            :title="titleNormalizing ? t('common.saving') : t('tags.titleRule.normalizeDb')"
            :aria-label="t('tags.titleRule.normalizeDb')"
          >
            <History :size="18" :class="{ spin: titleNormalizing }" />
          </button>
        </div>
      </div>

      <div v-if="titleRulesError" class="alert-banner error mb-3">
        <strong>{{ t('tags.titleRulesError') }}</strong> {{ titleRulesError }}
      </div>
      <div v-if="titleSavedMsg || titleNormalizeMsg" class="alert-banner success mb-3">
        {{ titleSavedMsg || titleNormalizeMsg }}
        <button type="button" class="close-btn" @click="titleSavedMsg = ''; titleNormalizeMsg = ''" :aria-label="t('common.close')"><X :size="16" /></button>
      </div>
      <div v-if="titleSaveError" class="alert-banner error mb-3">
        {{ titleSaveError }}
        <button type="button" class="close-btn" @click="titleSaveError = ''" :aria-label="t('common.close')"><X :size="16" /></button>
      </div>

      <div id="title-rules-panel" class="collapsible-body" :class="{ collapsed: titleCollapsed }" :aria-hidden="titleCollapsed" :inert="titleCollapsed">
        <div class="collapsible-inner">
          <!-- Title rules filter bar -->
          <div class="rules-filter-bar">
            <div class="filter-search-box">
              <Search :size="15" class="filter-search-icon" aria-hidden="true" />
              <input
                v-model="titleQuery"
                type="text"
                class="memphis-input compact filter-search-input"
                :placeholder="t('tags.titleRule.filter.searchPlaceholder')"
                :aria-label="t('tags.titleRule.filter.searchPlaceholder')"
              />
              <button
                v-if="titleQuery"
                type="button"
                class="filter-input-clear"
                :aria-label="t('tags.filter.clear')"
                @click="titleQuery = ''"
              >
                <X :size="14" />
              </button>
            </div>

            <UiSelect
              v-model="titleFilterProcess"
              :options="titleProcessSelectOptions"
              :aria-label="t('tags.titleRule.filter.allProcesses')"
              size="sm"
              class="filter-select"
            />

            <span class="filter-segmented" role="group" :aria-label="t('tags.titleRule.filter.applyGroupLabel')">
              <button
                type="button"
                :class="{ active: titleFilterApply === 'all' }"
                :aria-pressed="titleFilterApply === 'all'"
                @click="titleFilterApply = 'all'"
              >
                {{ t('tags.titleRule.filter.allApply') }}
              </button>
              <button
                type="button"
                :class="{ active: titleFilterApply === 'on' }"
                :aria-pressed="titleFilterApply === 'on'"
                @click="titleFilterApply = 'on'"
              >
                {{ t('tags.titleRule.filter.applyOn') }}
              </button>
              <button
                type="button"
                :class="{ active: titleFilterApply === 'off' }"
                :aria-pressed="titleFilterApply === 'off'"
                @click="titleFilterApply = 'off'"
              >
                {{ t('tags.titleRule.filter.applyOff') }}
              </button>
            </span>

            <button
              v-if="hasTitleFilter"
              type="button"
              class="filter-reset-btn"
              @click="clearTitleFilters"
            >
              <RotateCcw :size="14" aria-hidden="true" />
              <span>{{ t('tags.filter.clear') }}</span>
            </button>
          </div>

          <div class="rules-table-wrap">
            <table class="rules-table">
              <thead>
                <tr>
                  <th style="min-width: 140px">{{ t('tags.titleRule.column.process') }}</th>
                  <th style="min-width: 180px">{{ t('tags.titleRule.column.fixedTitle') }}</th>
                  <th style="min-width: 180px">{{ t('tags.titleRule.column.regex') }}</th>
                  <th style="min-width: 140px">{{ t('tags.titleRule.column.replacement') }}</th>
                  <th style="width: 110px">{{ t('tags.titleRule.column.applyOnWrite') }}</th>
                  <th style="width: 60px"></th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="!filteredTitleRules.length">
                  <td colspan="6">
                    <div class="empty-state">
                      <p>{{ titleRules.length ? t('tags.filter.noMatch') : t('tags.titleRule.noRules') }}</p>
                      <button v-if="titleRules.length && hasTitleFilter" type="button" class="filter-reset-btn inline-reset" @click="clearTitleFilters">
                        <RotateCcw :size="14" aria-hidden="true" />
                        <span>{{ t('tags.filter.clear') }}</span>
                      </button>
                    </div>
                  </td>
                </tr>
                <tr v-for="data in filteredTitleRules" :key="data._uid" :class="titleRowClass(data)">
                  <td>
                    <input
                      v-model="data.process"
                      :data-title-rule-uid="data._uid"
                      class="memphis-input compact mono"
                      :placeholder="t('tags.titleRule.placeholder.process')"
                      @focus="pinTitleRow(data)"
                      @input="markDirty(data)"
                    />
                  </td>
                  <td>
                    <input
                      v-model="data.title"
                      class="memphis-input compact"
                      :placeholder="t('tags.placeholder.any')"
                      @focus="pinTitleRow(data)"
                      @input="markDirty(data)"
                    />
                  </td>
                  <td>
                    <input
                      v-model="data.titleRegex"
                      class="memphis-input compact mono"
                      :placeholder="t('tags.placeholder.any')"
                      @focus="pinTitleRow(data)"
                      @input="markDirty(data)"
                    />
                  </td>
                  <td>
                    <input
                      v-model="data.titleReplacement"
                      class="memphis-input compact mono"
                      :placeholder="t('tags.placeholder.any')"
                      @focus="pinTitleRow(data)"
                      @input="markDirty(data)"
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      class="icon-toggle"
                      :class="{ on: data.applyOnWrite }"
                      @click="pinTitleRow(data); data.applyOnWrite = !data.applyOnWrite; markDirty(data)"
                      :title="data.applyOnWrite ? t('common.enabled') : t('common.disabled')"
                      :aria-pressed="data.applyOnWrite"
                    >
                      <Check v-if="data.applyOnWrite" :size="18" />
                      <X v-else :size="18" />
                    </button>
                  </td>
                  <td>
                    <button
                      type="button"
                      class="icon-btn danger"
                      @click="removeTitleRule(data)"
                      :title="t('common.delete')"
                      :aria-label="t('common.delete')"
                    >
                      <Trash2 :size="18" />
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </MemphisCard>
  </div>
</template>

<script setup>
import { ref, computed, inject, nextTick, watch, onMounted, onUnmounted } from 'vue'
import { useI18n } from '../../i18n/index.js'
import { configWriteHeaders } from '../../utils/configVersion.js'
import MemphisCard from '../../components/MemphisCard.vue'
import UiSelect from '../components/UiSelect.vue'
import { Plus, Save, Trash2, History, Check, X, ChevronDown, Search, Layers, RotateCcw } from '@lucide/vue'

const props = defineProps({
  embedded: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
})

const apiBase = inject('apiBase')
const { t } = useI18n()
const rootRef = ref(null)

// 为每条规则生成本地唯一键，供筛选、分组渲染及新增聚焦定位使用，保存时不会提交后端
let uidSeq = 1
const nextUid = () => `r_${uidSeq++}`

const UI_STATE_KEY = 'wta-tags-ui-state'
function readUiState() {
  try {
    return JSON.parse(sessionStorage.getItem(UI_STATE_KEY) || '{}')
  } catch {
    return {}
  }
}
const savedUiState = readUiState()

const rules = ref([])
const lastTagsWrite = ref('')
const tagError = ref('')
const savedMsg = ref('')
const saveError = ref('')
const saving = ref(false)
const titleRules = ref([])
const lastTitleWrite = ref('')
const titleRulesError = ref('')
const titleSavedMsg = ref('')
const titleSaveError = ref('')
const titleSaving = ref(false)
const titleNormalizing = ref(false)
const titleNormalizeMsg = ref('')
const tagsDirty = ref(false)
const tagsConflict = ref(false)
const titleConflict = ref(false)
const titleDirty = ref(false)

// 折叠与分组视图状态（在当前会话内记住，切换设置页签时不丢失）
const tagsCollapsed = ref(Boolean(savedUiState.tagsCollapsed))
const titleCollapsed = ref(Boolean(savedUiState.titleCollapsed))
const groupByTag = ref(Boolean(savedUiState.groupByTag))
const collapsedTagGroups = ref(new Set())

watch([tagsCollapsed, titleCollapsed, groupByTag], ([tc, ttc, gbt]) => {
  try {
    sessionStorage.setItem(UI_STATE_KEY, JSON.stringify({
      tagsCollapsed: tc,
      titleCollapsed: ttc,
      groupByTag: gbt,
    }))
  } catch {
    // 忽略无痕模式或受限环境下的存储异常
  }
})

// 标签规则筛选条件
const UNTAGGED_VALUE = '__untagged__'
const tagQuery = ref('')
const tagFilterTag = ref('')
const tagFilterMode = ref('')
// 正在编辑或刚新增的行暂时钉在可见列表中，防止筛选生效时输入到一半整行消失
const pinnedTagUids = ref(new Set())

// 标题规范化规则筛选条件
const titleQuery = ref('')
const titleFilterProcess = ref('')
const titleFilterApply = ref('all')
const pinnedTitleUids = ref(new Set())

watch([tagQuery, tagFilterTag, tagFilterMode], () => {
  pinnedTagUids.value = new Set()
})
watch([titleQuery, titleFilterProcess, titleFilterApply], () => {
  pinnedTitleUids.value = new Set()
})

const hasTagFilter = computed(() =>
  Boolean(tagQuery.value.trim() || tagFilterTag.value || tagFilterMode.value)
)
const hasTitleFilter = computed(() =>
  Boolean(titleQuery.value.trim() || titleFilterProcess.value || titleFilterApply.value !== 'all')
)

const tagFilterOptions = computed(() => {
  const counts = new Map()
  let untaggedCount = 0
  for (const r of rules.value) {
    const name = (r.tag || '').trim()
    if (!name) untaggedCount++
    else counts.set(name, (counts.get(name) || 0) + 1)
  }
  const list = [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([value, count]) => ({ value, label: value, count }))
  if (untaggedCount > 0) {
    list.push({ value: UNTAGGED_VALUE, label: t('tags.filter.untagged'), count: untaggedCount })
  }
  if (tagFilterTag.value && !list.some(opt => opt.value === tagFilterTag.value)) {
    list.unshift({
      value: tagFilterTag.value,
      label: tagFilterTag.value === UNTAGGED_VALUE ? t('tags.filter.untagged') : tagFilterTag.value,
      count: 0,
    })
  }
  return list
})

const tagFilterSelectOptions = computed(() => [
  { value: '', label: t('tags.filter.allTags') },
  ...tagFilterOptions.value.map(opt => ({ value: opt.value, label: `${opt.label} (${opt.count})` })),
])

const filteredRules = computed(() => {
  const q = tagQuery.value.trim().toLowerCase()
  const selectedTag = tagFilterTag.value
  const selectedMode = tagFilterMode.value
  const pinned = pinnedTagUids.value
  if (!q && !selectedTag && !selectedMode) return rules.value
  return rules.value.filter(r => {
    if (pinned.has(r._uid)) return true
    if (selectedTag) {
      const tagVal = (r.tag || '').trim()
      if (selectedTag === UNTAGGED_VALUE) {
        if (tagVal) return false
      } else if (tagVal !== selectedTag) {
        return false
      }
    }
    if (selectedMode && r.mode !== selectedMode) return false
    if (q) {
      const hit = (r.tag || '').toLowerCase().includes(q)
        || (r.process || '').toLowerCase().includes(q)
        || (r.titlePattern || '').toLowerCase().includes(q)
      if (!hit) return false
    }
    return true
  })
})

const groupedRules = computed(() => {
  if (!groupByTag.value) return []
  const groups = new Map()
  for (const row of filteredRules.value) {
    const rawTag = row._groupTag !== undefined ? row._groupTag : (row.tag || '').trim()
    const key = rawTag || UNTAGGED_VALUE
    let group = groups.get(key)
    if (!group) {
      group = {
        key,
        rawTag,
        label: rawTag || t('tags.filter.untagged'),
        rows: [],
        unsavedCount: 0,
      }
      groups.set(key, group)
    }
    group.rows.push(row)
    if (!row._saved && row.tag) group.unsavedCount++
  }
  return [...groups.values()].sort((a, b) => {
    if (a.key === UNTAGGED_VALUE) return 1
    if (b.key === UNTAGGED_VALUE) return -1
    return a.label.localeCompare(b.label)
  })
})

const allTagGroupsCollapsed = computed(() =>
  groupedRules.value.length > 0 && groupedRules.value.every(g => collapsedTagGroups.value.has(g.key))
)

const titleProcessOptions = computed(() => {
  const counts = new Map()
  for (const r of titleRules.value) {
    const proc = (r.process || '').trim()
    if (!proc) continue
    counts.set(proc, (counts.get(proc) || 0) + 1)
  }
  const list = [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([value, count]) => ({ value, label: value, count }))
  if (titleFilterProcess.value && !list.some(opt => opt.value === titleFilterProcess.value)) {
    list.unshift({ value: titleFilterProcess.value, label: titleFilterProcess.value, count: 0 })
  }
  return list
})

const titleProcessSelectOptions = computed(() => [
  { value: '', label: t('tags.titleRule.filter.allProcesses') },
  ...titleProcessOptions.value.map(opt => ({ value: opt.value, label: `${opt.label} (${opt.count})` })),
])

const filteredTitleRules = computed(() => {
  const q = titleQuery.value.trim().toLowerCase()
  const selectedProc = titleFilterProcess.value
  const applyMode = titleFilterApply.value
  const pinned = pinnedTitleUids.value
  if (!q && !selectedProc && applyMode === 'all') return titleRules.value
  return titleRules.value.filter(r => {
    if (pinned.has(r._uid)) return true
    if (selectedProc && (r.process || '').trim() !== selectedProc) return false
    if (applyMode === 'on' && !r.applyOnWrite) return false
    if (applyMode === 'off' && r.applyOnWrite) return false
    if (q) {
      const hit = (r.process || '').toLowerCase().includes(q)
        || (r.title || '').toLowerCase().includes(q)
        || (r.titleRegex || '').toLowerCase().includes(q)
        || (r.titleReplacement || '').toLowerCase().includes(q)
      if (!hit) return false
    }
    return true
  })
})

const newTitleCount = computed(() => titleRules.value.filter(r => !r._saved && r.process).length)

const modes = computed(() => [
  { v: 'Coexist', label: t('tags.mode.coexist') },
  { v: 'Overwrite', label: t('tags.mode.overwrite') },
])

const newCount = computed(() => rules.value.filter(r => !r._saved && r.tag).length)

function pinTagRow(row) {
  if (!hasTagFilter.value || pinnedTagUids.value.has(row._uid)) return
  const next = new Set(pinnedTagUids.value)
  next.add(row._uid)
  pinnedTagUids.value = next
}

function pinTitleRow(row) {
  if (!hasTitleFilter.value || pinnedTitleUids.value.has(row._uid)) return
  const next = new Set(pinnedTitleUids.value)
  next.add(row._uid)
  pinnedTitleUids.value = next
}

function clearTagFilters() {
  tagQuery.value = ''
  tagFilterTag.value = ''
  tagFilterMode.value = ''
  pinnedTagUids.value = new Set()
}

function clearTitleFilters() {
  titleQuery.value = ''
  titleFilterProcess.value = ''
  titleFilterApply.value = 'all'
  pinnedTitleUids.value = new Set()
}

function toggleGroupByTag() {
  groupByTag.value = !groupByTag.value
  if (groupByTag.value) {
    for (const r of rules.value) r._groupTag = (r.tag || '').trim()
  }
}

function syncGroupTag(row) {
  if (groupByTag.value) row._groupTag = (row.tag || '').trim()
}

function isTagGroupCollapsed(groupKey) {
  return collapsedTagGroups.value.has(groupKey)
}

function toggleTagGroup(groupKey) {
  const next = new Set(collapsedTagGroups.value)
  if (next.has(groupKey)) next.delete(groupKey)
  else next.add(groupKey)
  collapsedTagGroups.value = next
}

function toggleAllTagGroups() {
  if (allTagGroupsCollapsed.value) {
    collapsedTagGroups.value = new Set()
  } else {
    collapsedTagGroups.value = new Set(groupedRules.value.map(g => g.key))
  }
}

let timer = null
let pollingGeneration = 0
let loadGeneration = 0
let loadController = null

async function pollRules(generation) {
  if (!props.active) return
  await loadRules()
  if (generation !== pollingGeneration || document.hidden || !props.active) return
  timer = setTimeout(() => pollRules(generation), 2000)
}

function startPolling() {
  stopPolling()
  if (!props.active || document.hidden) return
  const generation = ++pollingGeneration
  pollRules(generation)
}

function stopPolling() {
  pollingGeneration++
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  loadController?.abort()
  loadController = null
}

function handleVisibility() {
  if (document.hidden || !props.active) stopPolling()
  else startPolling()
}

watch(() => props.active, (active) => {
  if (active) startPolling()
  else stopPolling()
})

onMounted(() => {
  if (props.active) startPolling()
  document.addEventListener('visibilitychange', handleVisibility)
})

onUnmounted(() => {
  stopPolling()
  document.removeEventListener('visibilitychange', handleVisibility)
})

function key(r) {
  return `${r.tag}|${r.process}|${r.titlePattern}`
}

function rowClass(data) {
  return data._saved ? '' : 'unsaved-row'
}

function markDirty(row) {
  row._saved = false
}

async function loadRules() {
  const generation = ++loadGeneration
  loadController?.abort()
  const controller = new AbortController()
  loadController = controller
  try {
    const r = await fetch(`${apiBase}/api/tags/status`, { signal: controller.signal })
    if (!r.ok) return
    const data = await r.json()
    if (generation !== loadGeneration) return

    // ---- tags.json ----
    const tagsWrite = data.tags?.lastWrite || ''
    tagError.value = data.tags?.error || ''
    if ((tagsWrite !== lastTagsWrite.value || !tagsWrite) && (tagsDirty.value || rules.value.some(r => !r._saved))) {
      tagsConflict.value = true
    } else if (tagsWrite !== lastTagsWrite.value || !tagsWrite) {
      lastTagsWrite.value = tagsWrite
      const serverRules = (data.tags?.rules || []).map(rule => {
        const tag = rule.tag || ''
        return {
          _uid: nextUid(),
          _groupTag: tag.trim(),
          tag,
          process: rule.process || '',
          titlePattern: rule.titlePattern || '',
          weight: rule.weight ?? 0,
          mode: rule.mode || 'Coexist',
          _saved: true,
        }
      })
      const serverKeys = new Set(serverRules.map(k => key(k)))
      const unsaved = rules.value.filter(r => !r._saved && r.tag && !serverKeys.has(key(r)))
      rules.value = [...serverRules, ...unsaved]
    }

    // ---- title_rules.json ----
    const titleWrite = data.titleRules?.lastWrite || ''
    titleRulesError.value = data.titleRules?.error || ''
    if ((titleWrite !== lastTitleWrite.value || !titleWrite) && (titleDirty.value || titleRules.value.some(r => !r._saved))) {
      titleConflict.value = true
    } else if (titleWrite !== lastTitleWrite.value || !titleWrite) {
      lastTitleWrite.value = titleWrite
      const serverTitleRules = (data.titleRules?.rules || []).map(rule => ({
        _uid: nextUid(),
        process: rule.process || '',
        title: rule.title || '',
        titleRegex: rule.titleRegex || '',
        titleReplacement: rule.titleReplacement || '',
        applyOnWrite: !!rule.applyOnWrite,
        _saved: true,
      }))
      const serverTitleKeys = new Set(serverTitleRules.map(r => titleKey(r)))
      const unsavedTitle = titleRules.value.filter(r => !r._saved && r.process && !serverTitleKeys.has(titleKey(r)))
      titleRules.value = [...serverTitleRules, ...unsavedTitle]
    }
  } catch (e) {
    if (e.name !== 'AbortError') console.error('loadRules:', e)
  } finally {
    if (loadController === controller) loadController = null
  }
}

async function addRule(presetTag = null) {
  tagsCollapsed.value = false
  const initialTag = typeof presetTag === 'string'
    ? presetTag
    : (tagFilterTag.value && tagFilterTag.value !== UNTAGGED_VALUE ? tagFilterTag.value : '')
  const uid = nextUid()
  const row = {
    _uid: uid,
    _groupTag: initialTag.trim(),
    tag: initialTag,
    process: '',
    titlePattern: '',
    weight: 0,
    mode: tagFilterMode.value || 'Coexist',
    _saved: false,
  }
  rules.value.push(row)
  if (hasTagFilter.value) {
    const next = new Set(pinnedTagUids.value)
    next.add(uid)
    pinnedTagUids.value = next
  }
  if (groupByTag.value) {
    const groupKey = row._groupTag || UNTAGGED_VALUE
    if (collapsedTagGroups.value.has(groupKey)) {
      const next = new Set(collapsedTagGroups.value)
      next.delete(groupKey)
      collapsedTagGroups.value = next
    }
  }
  await nextTick()
  const input = rootRef.value?.querySelector(`[data-rule-uid="${uid}"]`)
  input?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  input?.focus()
}

function removeRule(row) {
  const index = rules.value.indexOf(row)
  if (index < 0) return
  tagsDirty.value = true
  rules.value.splice(index, 1)
}

async function addTitleRule() {
  titleCollapsed.value = false
  const uid = nextUid()
  const row = {
    _uid: uid,
    process: titleFilterProcess.value || '',
    title: '',
    titleRegex: '',
    titleReplacement: '',
    applyOnWrite: titleFilterApply.value === 'on',
    _saved: false,
  }
  titleRules.value.push(row)
  if (hasTitleFilter.value) {
    const next = new Set(pinnedTitleUids.value)
    next.add(uid)
    pinnedTitleUids.value = next
  }
  await nextTick()
  const input = rootRef.value?.querySelector(`[data-title-rule-uid="${uid}"]`)
  input?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  input?.focus()
}

function removeTitleRule(row) {
  const index = titleRules.value.indexOf(row)
  if (index < 0) return
  titleDirty.value = true
  titleRules.value.splice(index, 1)
}

function titleKey(r) {
  return `${r.process}|${r.title}|${r.titleRegex}|${r.titleReplacement}|${r.applyOnWrite}`
}

function titleRowClass(data) {
  return data._saved ? '' : 'unsaved-row'
}

async function reloadRules() {
  if (!window.confirm(t('tags.discardConfirm'))) return
  rules.value = []; titleRules.value = []
  tagsDirty.value = false; titleDirty.value = false
  tagsConflict.value = false; titleConflict.value = false
  pinnedTagUids.value = new Set()
  pinnedTitleUids.value = new Set()
  lastTagsWrite.value = ''; lastTitleWrite.value = ''
  await loadRules()
}

async function saveRules() {
  saving.value = true
  savedMsg.value = ''
  saveError.value = ''
  try {
    const body = rules.value
      .filter(r => r.tag)
      .map(r => ({
        tag: r.tag,
        process: r.process || null,
        titlePattern: r.titlePattern || null,
        weight: r.weight,
        mode: r.mode,
      }))
    const r = await fetch(`${apiBase}/api/tags/save`, {
      method: 'PUT',
      headers: configWriteHeaders(lastTagsWrite.value),
      body: JSON.stringify(body),
    })
    if (r.ok) {
      const data = await r.json()
      savedMsg.value = data.message || t('tags.savedCount', { count: data.saved })
      tagsDirty.value = false
      tagsConflict.value = false
      pinnedTagUids.value = new Set()
      rules.value.forEach(r => {
        r._saved = true
        r._groupTag = (r.tag || '').trim()
      })
      lastTagsWrite.value = ''
      await loadRules()
    } else {
      const data = await r.json().catch(() => ({}))
      saveError.value = data.error || t('tags.error.saveFailed', { status: r.status })
    }
  } catch (e) {
    saveError.value = t('tags.error.backendUnreachable', { message: e.message })
  }
  saving.value = false
}

async function saveTitleRules() {
  titleSaving.value = true
  titleSavedMsg.value = ''
  titleSaveError.value = ''
  titleNormalizeMsg.value = ''
  try {
    const body = titleRules.value
      .filter(r => r.process)
      .map(r => ({
        process: r.process,
        title: r.title || null,
        titleRegex: r.titleRegex || null,
        titleReplacement: r.titleReplacement || null,
        applyOnWrite: !!r.applyOnWrite,
      }))
    const r = await fetch(`${apiBase}/api/title-rules/save`, {
      method: 'PUT',
      headers: configWriteHeaders(lastTitleWrite.value),
      body: JSON.stringify(body),
    })
    if (r.ok) {
      const data = await r.json()
      titleSavedMsg.value = t('tags.titleRule.savedCount', { count: data.saved })
      titleDirty.value = false
      titleConflict.value = false
      pinnedTitleUids.value = new Set()
      titleRules.value.forEach(r => { r._saved = true })
      lastTitleWrite.value = ''
      await loadRules()
    } else {
      const data = await r.json().catch(() => ({}))
      titleSaveError.value = data.error || t('tags.error.saveFailed', { status: r.status })
    }
  } catch (e) {
    titleSaveError.value = t('tags.error.backendUnreachable', { message: e.message })
  }
  titleSaving.value = false
}

async function normalizeDb() {
  if (!window.confirm(t('tags.titleRule.normalizeConfirm'))) return
  titleNormalizing.value = true
  titleSavedMsg.value = ''
  titleSaveError.value = ''
  titleNormalizeMsg.value = ''
  try {
    const r = await fetch(`${apiBase}/api/title-rules/normalize-db`, { method: 'POST' })
    if (r.ok) {
      const data = await r.json()
      titleNormalizeMsg.value = t('tags.titleRule.normalizeResult', {
        total: data.totalRows,
        modified: data.modifiedRows,
      })
    } else {
      const data = await r.json().catch(() => ({}))
      titleSaveError.value = data.error || t('tags.error.saveFailed', { status: r.status })
    }
  } catch (e) {
    titleSaveError.value = t('tags.error.backendUnreachable', { message: e.message })
  }
  titleNormalizing.value = false
}
</script>

<style lang="scss" scoped>
.tags-page {
  width: 100%;
}

.rules-card {
  transition: padding var(--motion-fast) var(--motion-standard);

  &.is-collapsed .card-header-row {
    margin-bottom: 0;
  }
}

.title-rules-card {
  margin-top: 20px;
}

.card-header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14px;
  flex-wrap: wrap;
  gap: 12px;
  transition: margin-bottom var(--motion-fast) var(--motion-standard);
}

.collapse-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 4px 10px 4px 4px;
  margin-inline-start: -4px;
  border: 0;
  border-radius: var(--radius-button);
  background: transparent;
  color: var(--text-color);
  cursor: pointer;
  text-align: start;
  transition: background-color var(--motion-fast) var(--motion-standard);

  &:hover {
    background: color-mix(in oklab, var(--text-color) 6%, transparent);
  }

  &:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }
}

.collapse-chevron {
  color: var(--text-color-secondary);
  flex-shrink: 0;
  transition: transform var(--motion-fast) var(--motion-standard), color var(--motion-fast) var(--motion-standard);

  &.collapsed {
    transform: rotate(-90deg);
  }
}

.card-title {
  font-family: var(--ui-font-display);
  font-size: 1.05rem;
  font-weight: 600;
  color: var(--text-color);
  margin: 0;
}

.filter-count-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: var(--radius-pill);
  background: var(--container-primary-bg);
  color: var(--on-primary-container);
  font-size: 0.76rem;
  font-weight: 600;
}

.unsaved-count {
  display: inline-block;
  padding: 2px 9px;
  border-radius: var(--radius-pill);
  background: color-mix(in oklab, var(--warning-color) 16%, transparent);
  font-size: 0.78rem;
  color: var(--warning-color);
  font-weight: 600;
}

.actions {
  display: flex;
  gap: 8px;
}

.collapsible-body {
  display: grid;
  grid-template-rows: 1fr;
  opacity: 1;
  transition: grid-template-rows var(--motion-normal) var(--motion-standard), opacity var(--motion-fast) var(--motion-standard);

  &.collapsed {
    grid-template-rows: 0fr;
    opacity: 0;
    pointer-events: none;
  }
}

.collapsible-inner {
  overflow: hidden;
  min-height: 0;
  margin: 0 -2px;
  padding: 2px 2px 0;
}

.rules-filter-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--card-border-color);
  background: color-mix(in oklab, var(--surface-100) var(--surface-control-alpha, 100%), transparent);
}

.filter-search-box {
  position: relative;
  flex: 1 1 220px;
  min-width: 180px;
  display: flex;
  align-items: center;
}

.filter-search-icon {
  position: absolute;
  inset-inline-start: 10px;
  color: var(--text-color-secondary);
  pointer-events: none;
}

.filter-search-input {
  min-height: 34px;
  padding-inline-start: 32px !important;
  padding-inline-end: 28px !important;
}

.filter-input-clear {
  position: absolute;
  inset-inline-end: 6px;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--text-color-secondary);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color var(--motion-fast) var(--motion-standard), color var(--motion-fast) var(--motion-standard);

  &:hover {
    background: color-mix(in oklab, var(--text-color) 10%, transparent);
    color: var(--text-color);
  }
}

.filter-select {
  min-width: 148px;
  max-width: 220px;
}

.filter-segmented {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  gap: 2px;
  min-height: 34px;
  border-radius: var(--radius-button);
  border: 1px solid var(--control-border);
  background: color-mix(in oklab, var(--surface-card) var(--surface-control-alpha, 100%), transparent);

  button {
    min-height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: calc(var(--radius-button) - 2px);
    background: transparent;
    color: var(--text-color-secondary);
    font-size: 0.8rem;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--motion-standard), color var(--motion-fast) var(--motion-standard);

    &:hover {
      color: var(--text-color);
    }

    &.active {
      background: var(--container-primary-bg);
      color: var(--on-primary-container);
      font-weight: 600;
    }
  }
}

.filter-toggle-btn,
.filter-reset-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 11px;
  border-radius: var(--radius-button);
  border: 1px solid var(--control-border);
  background: color-mix(in oklab, var(--surface-card) var(--surface-control-alpha, 100%), transparent);
  color: var(--text-color-secondary);
  font-size: 0.8rem;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color var(--motion-fast) var(--motion-standard),
    border-color var(--motion-fast) var(--motion-standard),
    color var(--motion-fast) var(--motion-standard);

  &:hover {
    color: var(--text-color);
    background: var(--control-bg-hover);
  }
}

.filter-toggle-btn.active {
  border-color: color-mix(in oklab, var(--primary-color) 45%, var(--control-border));
  background: var(--container-primary-bg);
  color: var(--on-primary-container);
  font-weight: 600;
}

.filter-reset-btn {
  color: var(--primary-color);
  border-color: color-mix(in oklab, var(--primary-color) 35%, var(--control-border));

  &:hover {
    background: var(--container-primary-bg);
    color: var(--on-primary-container);
  }
}

.inline-reset {
  margin-top: 10px;
}

.tag-groups-list {
  display: grid;
  gap: 10px;
}

.tag-group-section {
  border-radius: var(--radius-md);
  border: 1px solid var(--card-border-color);
  background: color-mix(in oklab, var(--surface-card) var(--surface-control-alpha, 100%), transparent);
  overflow: hidden;
}

.tag-group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px 6px 8px;
  background: color-mix(in oklab, var(--surface-100) var(--surface-control-alpha, 100%), transparent);
  border-bottom: 1px solid var(--card-border-color);
  transition: border-color var(--motion-fast) var(--motion-standard);

  .tag-group-section.is-collapsed & {
    border-bottom-color: transparent;
  }
}

.tag-group-toggle {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 6px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-color);
  cursor: pointer;
  text-align: start;

  &:hover {
    background: color-mix(in oklab, var(--text-color) 6%, transparent);
  }
}

.tag-group-name {
  font-weight: 600;
  font-size: 0.9rem;
  color: var(--text-color);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-group-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: var(--radius-pill);
  background: color-mix(in oklab, var(--text-color) 8%, transparent);
  color: var(--text-color-secondary);
  font-size: 0.74rem;
  font-weight: 600;
}

.tag-group-unsaved {
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--warning-color);
}

.tag-group-add {
  width: 28px;
  height: 28px;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-button);
  background: var(--control-bg);
  color: var(--text-color-secondary);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color var(--motion-fast) var(--motion-standard), color var(--motion-fast) var(--motion-standard);

  &:hover {
    color: var(--primary-color);
    border-color: color-mix(in oklab, var(--primary-color) 45%, var(--control-border));
    background: var(--container-primary-bg);
  }
}

.rules-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--card-border-color);
  border-radius: var(--radius-md);
  background: color-mix(in oklab, var(--surface-card) var(--surface-control-alpha, 100%), transparent);

  &.group-table-wrap {
    border: 0;
    border-radius: 0;
    background: transparent;
  }
}

.rules-table {
  width: 100%;
  border-collapse: collapse;

  thead th {
    background: color-mix(in oklab, var(--surface-100) var(--surface-control-alpha, 100%), transparent);
    color: var(--text-color-secondary);
    border: 0;
    border-bottom: 1px solid var(--card-border-color);
    font-weight: 600;
    font-size: 0.8rem;
    padding: 11px 14px;
    text-align: left;
    white-space: nowrap;
  }

  tbody tr {
    border: 0;
    background: transparent;
    transition: background-color var(--motion-fast) var(--motion-standard);

    &:hover {
      background: var(--state-hover);
    }

    &.unsaved-row {
      background: color-mix(in oklab, var(--warning-color) 9%, transparent);
      box-shadow: inset 3px 0 0 var(--warning-color);
    }

    td {
      color: var(--text-color);
      padding: 10px 14px;
      border: 0;
      border-bottom: 1px solid color-mix(in oklab, var(--card-border-color) 72%, transparent);
      vertical-align: middle;
    }

    &:last-child td {
      border-bottom: 0;
    }
  }
}

.memphis-input {
  width: 100%;
  padding: 6px 10px;
  border: 1px solid var(--control-border);
  border-bottom-color: var(--control-border-bottom);
  border-radius: var(--radius-control);
  background: color-mix(in oklab, var(--settings-input-bg) var(--surface-control-alpha, 100%), transparent);
  color: var(--text-color);
  font-weight: 400;
  transition: border-color var(--motion-fast) var(--motion-standard);

  &.compact {
    font-size: 0.86rem;
  }

  &.mono {
    font-family: var(--ui-font-mono);
  }

  &:focus {
    outline: none;
    border-color: var(--primary-color);
  }
}

.table-mode-toggle {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 2px;
  gap: 2px;
  min-height: 34px;
  border-radius: var(--radius-button);
  border: 1px solid var(--control-border);
  background: color-mix(in oklab, var(--surface-100) var(--surface-control-alpha, 100%), transparent);

  button {
    border: 0;
    border-radius: calc(var(--radius-button) - 2px);
    background: transparent;
    color: var(--text-color-secondary);
    font-size: 0.78rem;
    font-weight: 500;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--motion-standard), color var(--motion-fast) var(--motion-standard);
  }

  button.active {
    background: var(--container-primary-bg);
    color: var(--on-primary-container);
    font-weight: 600;
  }
}

.empty-state {
  text-align: center;
  padding: 32px 16px;
  color: var(--text-color-secondary);

  p {
    margin: 0;
  }
}

:deep(.memphis-datatable) {
  .unsaved-row {
    background: color-mix(in oklab, var(--warning-color) 9%, transparent);
    box-shadow: inset 3px 0 0 var(--warning-color);
  }
}

:deep(.group-datatable) {
  .p-datatable-table-container {
    border: 0;
    border-radius: 0;
  }
}

@media (max-width: 700px) {
  .filter-search-box {
    flex: 1 1 100%;
  }

  .filter-select {
    flex: 1 1 140px;
    max-width: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .collapsible-body,
  .collapse-chevron,
  .rules-card,
  .card-header-row {
    transition: none;
  }
}
</style>
