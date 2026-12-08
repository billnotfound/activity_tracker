<!--
  Settings page — backend config + theme settings + language switcher
-->
<template>
  <div class="settings-page" :data-page-ready="initialRenderReady">
    <h2 class="page-title">{{ t('settings.pageTitle') }}</h2>

    <!-- Connection status -->
    <div class="status-banner mb-3" :class="statusClass">
      {{ statusText }}
      <span v-if="saving" class="spinner">⏳</span>
    </div>

    <UiNotice v-if="feedback" :tone="feedbackTone">{{ feedback }}</UiNotice>
    <!-- Tabs -->
    <div class="settings-tabs-nav">
      <Tabs v-model:value="activeTab" class="memphis-tabs">
      <TabList>
        <div
          ref="settingsTabFrameEl"
          class="settings-tab-frame"
          :style="settingsTabFrameStyle"
          aria-hidden="true"
          role="presentation"
        ></div>
        <Tab value="appearance">{{ t('settings.tab.appearance') }}</Tab>
        <Tab value="tracking">{{ t('settings.tab.tracking') }}</Tab>
        <Tab value="tags">{{ t('settings.tab.tags') }}</Tab>
        <Tab value="time">{{ t('settings.tab.time') }}</Tab>
        <Tab value="database">{{ t('settings.tab.database') }}</Tab>
        <Tab value="licenses">{{ t('settings.tab.licenses') }}</Tab>
      </TabList>
      <TabPanels>
      <!-- Appearance Tab -->
      <TabPanel value="appearance">
        <MemphisCard>
          <h3 class="section-title">{{ t('settings.appearance.uiStyle') }}</h3>
          <div class="ui-style-controls">
            <select
              id="ui-style-select"
              name="uiStyle"
              :value="uiStyle"
              class="memphis-select style-select"
              :aria-label="t('settings.appearance.uiStyle')"
              @change="onUiStyleChange($event.target.value)"
            >
              <option value="classic">{{ t('settings.appearance.style.classic.option') }}</option>
              <option value="fluent">{{ t('settings.appearance.style.fluent.option') }}</option>
              <option value="md3">{{ t('settings.appearance.style.md3.option') }}</option>
            </select>

            <Transition name="custom-expand">
              <div v-if="uiStyle === 'fluent'" class="opacity-control">
                <label for="fluent-opacity-slider">{{ t('settings.appearance.fluentOpacity') }}</label>
                <input
                  id="fluent-opacity-slider"
                  type="range"
                  min="0"
                  max="100"
                  step="0.1"
                  :value="sliderOpacity"
                  :aria-valuetext="`${Math.round(sliderOpacity)}%`"
                  :style="{ '--control-value': sliderOpacity, '--attr-min': 0, '--attr-max': 100 }"
                  class="fluent-slider"
                  @pointerdown="startOpacityDrag"
                  @input="onOpacityInput"
                  @change="onOpacityChange"
                  @keydown="onOpacityKeydown"
                />
                <span class="opacity-value">{{ Math.round(sliderOpacity) }}%</span>
              </div>
            </Transition>
          </div>

          <div class="divider"></div>

          <h3 class="section-title">{{ t('settings.card.language') }}</h3>
          <select :value="locale" class="memphis-select language-select" @change="setLocale($event.target.value)">
            <option v-for="lang in languages" :key="lang.code" :value="lang.code">{{ lang.name }}</option>
          </select>

          <div class="divider"></div>

          <h3 class="section-title">{{ t('settings.appearance.theme') }}</h3>
          <div class="theme-control-bar">
            <div ref="themeMenuRef" class="theme-mode-dropdown">
              <button
                type="button"
                class="theme-mode-trigger"
                :aria-label="t('settings.appearance.theme')"
                :aria-expanded="themeMenuOpen"
                aria-haspopup="menu"
                @click="themeMenuOpen = !themeMenuOpen"
              >
                <span class="theme-mode-trigger-left">
                  <component :is="isScheduled ? Clock : SunMoon" :size="18" aria-hidden="true" />
                  <span class="theme-mode-trigger-text">
                    <span>{{ currentModePrimaryLabel }}</span>
                    <small v-if="currentModeSubLabel" class="theme-mode-sub">{{ currentModeSubLabel }}</small>
                  </span>
                </span>
                <ChevronRight :size="16" class="theme-mode-chevron" :class="{ open: themeMenuOpen }" aria-hidden="true" />
              </button>

              <Transition name="custom-expand">
                <div v-if="themeMenuOpen" class="theme-mode-menu" role="menu">
                  <button
                    v-for="opt in colorModeOptions"
                    :key="opt.value"
                    type="button"
                    role="menuitemradio"
                    class="theme-mode-item"
                    :class="{ active: colorMode === opt.value }"
                    :aria-checked="colorMode === opt.value"
                    @click="chooseColorMode(opt.value)"
                  >
                    <span class="theme-mode-item-label">
                      <span>{{ opt.label }}</span>
                      <small v-if="opt.sublabel">{{ opt.sublabel }}</small>
                    </span>
                    <Check v-if="colorMode === opt.value" :size="16" aria-hidden="true" />
                  </button>
                </div>
              </Transition>
            </div>

            <div class="theme-auto-control">
              <button
                data-testid="theme-schedule-toggle"
                type="button"
                class="icon-toggle"
                :class="{ on: isScheduled }"
                @click="toggleSchedule"
                :aria-pressed="isScheduled"
                :title="isScheduled ? t('common.enabled') : t('common.disabled')"
              >
                <Check v-if="isScheduled" :size="18" />
                <X v-else :size="18" />
              </button>
              <div class="theme-auto-text">
                <span class="theme-auto-title">{{ t('settings.appearance.schedule.title') }}</span>
                <span class="theme-auto-help">{{ t('settings.appearance.schedule.help') }}</span>
              </div>
            </div>
          </div>

          <Transition name="custom-expand">
            <div v-if="isScheduled" class="theme-schedule-panel">
              <div class="schedule-time-fields">
                <div class="schedule-time-field">
                  <label for="theme-schedule-light">
                    <Sun :size="15" aria-hidden="true" />
                    <span>{{ t('settings.appearance.schedule.lightStart') }}</span>
                  </label>
                  <input
                    id="theme-schedule-light"
                    data-testid="schedule-light-input"
                    type="time"
                    step="60"
                    :value="scheduleLightStart"
                    class="memphis-text-input schedule-time-input"
                    @input="onScheduleTimeChange('light', $event)"
                    @change="onScheduleTimeChange('light', $event)"
                  />
                </div>
                <div class="schedule-time-field">
                  <label for="theme-schedule-dark">
                    <Moon :size="15" aria-hidden="true" />
                    <span>{{ t('settings.appearance.schedule.darkStart') }}</span>
                  </label>
                  <input
                    id="theme-schedule-dark"
                    data-testid="schedule-dark-input"
                    type="time"
                    step="60"
                    :value="scheduleDarkStart"
                    class="memphis-text-input schedule-time-input"
                    @input="onScheduleTimeChange('dark', $event)"
                    @change="onScheduleTimeChange('dark', $event)"
                  />
                </div>
              </div>
              <span class="schedule-status-pill">{{ scheduleStatusText }}</span>
            </div>
          </Transition>

          <div class="palette-controls">
            <div class="palette-controls-content">
              <div class="theme-groups">
                <div v-for="mode in visiblePaletteModes" :key="mode" class="theme-group">
                  <span class="theme-group-label">
                    <span>{{ t(`settings.appearance.${mode}`) }}</span>
                    <span
                      v-if="(colorMode === 'system' || colorMode === 'schedule') && (mode === 'dark') === isDark"
                      class="theme-group-active-badge"
                    >{{ t('settings.appearance.mode.activeNow') }}</span>
                  </span>
                  <div class="theme-group-body">
                    <div class="theme-selector">
                      <button
                        v-for="th in mode === 'light' ? lightThemes : darkThemes"
                        :key="th.id"
                        class="theme-option"
                        :class="{ active: mode === 'light' ? lightTheme === th.id : darkTheme === th.id }"
                        @click="selectTheme(th)"
                      >
                        <ThemeOrb :colors="themePreviewColors(th)" />
                        <span class="theme-name">{{ th.name }}</span>
                      </button>
                      <button
                        class="custom-palette-toggle"
                        :data-mode="mode"
                        :aria-expanded="openCustomPalettes[mode]"
                        :title="t(`settings.appearance.custom.${mode}Scheme`)"
                        @click="openCustomPalettes[mode] = !openCustomPalettes[mode]"
                      >
                        <X v-if="openCustomPalettes[mode]" :size="18" />
                        <Plus v-else :size="18" />
                      </button>
                    </div>
                    <Transition name="custom-expand">
                      <section v-if="openCustomPalettes[mode]" class="custom-theme-editor" :data-mode="mode">
                        <div class="custom-theme-editor-head">
                          <strong>{{ t(`settings.appearance.custom.${mode}Scheme`) }}</strong>
                          <ThemeOrb :colors="customPreview(mode)" class="custom-orb" />
                        </div>
                        <input
                          v-model.trim="customDrafts[mode].name"
                          type="text"
                          class="custom-theme-name"
                          maxlength="40"
                          :placeholder="t('settings.appearance.custom.schemeName')"
                        />
                        <div class="custom-color-list">
                          <label v-for="(key, index) in customColorKeys" :key="key" class="custom-color-field">
                            <span>{{ t(`settings.appearance.custom.${key}`) }}</span>
                            <input v-model="customDrafts[mode].colors[index]" type="color" class="color-dot" :aria-label="t(`settings.appearance.custom.${key}`)" />
                            <input v-model.trim="customDrafts[mode].colors[index]" type="text" class="custom-hex-input" maxlength="7" spellcheck="false" />
                          </label>
                        </div>
                        <button class="custom-palette-save" :disabled="!customDraftValid(mode)" @click="saveCustomScheme(mode)">
                          <Check :size="16" />
                          <span>{{ customSaved[mode] ? t('settings.appearance.paletteSaved') : t('settings.appearance.savePalette') }}</span>
                        </button>
                      </section>
                    </Transition>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="divider"></div>

          <h3 class="section-title">{{ t('settings.appearance.pageTransition') }}</h3>
          <div class="button-group">
            <button
              class="option-button"
              :class="{ active: pageTransition === 'slide' }"
              @click="theme.setPageTransition('slide')"
            >
              <ArrowRight :size="24" />
              <span>{{ t('settings.appearance.slide') }}</span>
            </button>
            <button
              class="option-button"
              :class="{ active: pageTransition === 'geometric' }"
              @click="theme.setPageTransition('geometric')"
            >
              <Grid :size="24" />
              <span>{{ t('settings.appearance.geometric') }}</span>
            </button>
          </div>
        </MemphisCard>
      </TabPanel>

      <!-- Tracking Tab -->
      <TabPanel value="tracking">
        <MemphisCard>
          <h3 class="section-title">{{ t('settings.tracking.status') }}</h3>
          <div class="toggle-row mb-3">
            <button
              class="icon-toggle"
              :class="{ on: form.trackingEnabled }"
              @click="form.trackingEnabled = !form.trackingEnabled"
              :aria-pressed="form.trackingEnabled"
              :title="form.trackingEnabled ? t('settings.trackingEnabled') : t('settings.trackingPaused')"
            >
              <Check v-if="form.trackingEnabled" :size="18" />
              <X v-else :size="18" />
            </button>
            <span class="toggle-label">
              <strong>{{ form.trackingEnabled ? t('settings.trackingEnabled') : t('settings.trackingPaused') }}</strong>
            </span>
          </div>
          <p class="help-text">{{ t('settings.trackingDescription') }}</p>

          <div class="divider"></div>

          <h3 class="section-title">{{ t('settings.tracking.pollInterval') }}</h3>
          <div class="input-grid">
            <div class="input-field">
              <label>
                {{ t('settings.windowPollLabel') }}
                <SettingHelp :text="t('settings.windowPollHelp')" />
              </label>
              <div class="unit-control"><InputNumber v-model="form.windowPollSeconds" :min="1" :placeholder="t('settings.windowPollPlaceholder')" /><span>{{ t('time.seconds.suffix') }}</span></div>
            </div>
            <div class="input-field">
              <label>
                {{ t('settings.processPollLabel') }}
                <SettingHelp :text="t('settings.processPollHelp')" />
              </label>
              <div class="unit-control"><InputNumber v-model="form.processPollSeconds" :min="5" :placeholder="t('settings.processPollPlaceholder')" /><span>{{ t('time.seconds.suffix') }}</span></div>
            </div>
            <div class="input-field">
              <label>
                {{ t('settings.mediaPollLabel') }}
                <SettingHelp :text="t('settings.mediaPollHelp')" />
              </label>
              <div class="unit-control"><InputNumber v-model="form.mediaPollSeconds" :min="1" :placeholder="t('settings.mediaPollPlaceholder')" /><span>{{ t('time.seconds.suffix') }}</span></div>
            </div>
          </div>

          <div class="divider"></div>

          <h3 class="section-title">{{ t('settings.tracking.idleDetection') }}</h3>
          <div class="input-field">
            <label>
              {{ t('settings.idleThresholdLabel') }}
              <SettingHelp :text="t('settings.idleThresholdHelp')" />
            </label>
            <div class="unit-control"><InputNumber v-model="form.idleThresholdMinutes" :min="1" :placeholder="t('settings.idleThresholdPlaceholder')" /><span>{{ t('time.minutes.suffix') }}</span></div>
          </div>

          <div class="checkbox-list">
            <div class="checkbox-item">
              <button
                class="icon-toggle"
                :class="{ on: form.fullscreenBypassIdle }"
                @click="form.fullscreenBypassIdle = !form.fullscreenBypassIdle"
                :aria-pressed="form.fullscreenBypassIdle"
                :title="form.fullscreenBypassIdle ? t('common.enabled') : t('common.disabled')"
              >
                <Check v-if="form.fullscreenBypassIdle" :size="18" />
                <X v-else :size="18" />
              </button>
              <label @click="form.fullscreenBypassIdle = !form.fullscreenBypassIdle">
                {{ t('settings.fullscreenBypassLabel') }}
                <SettingHelp :text="t('settings.fullscreenBypassHelp')" />
              </label>
            </div>
            <div class="checkbox-item">
              <button
                class="icon-toggle"
                :class="{ on: form.mergeSameProcessSwitches }"
                @click="form.mergeSameProcessSwitches = !form.mergeSameProcessSwitches"
                :aria-pressed="form.mergeSameProcessSwitches"
                :title="form.mergeSameProcessSwitches ? t('common.enabled') : t('common.disabled')"
              >
                <Check v-if="form.mergeSameProcessSwitches" :size="18" />
                <X v-else :size="18" />
              </button>
              <label @click="form.mergeSameProcessSwitches = !form.mergeSameProcessSwitches">
                {{ t('settings.mergeSwitchesLabel') }}
                <SettingHelp :text="t('settings.mergeSwitchesHelp')" />
              </label>
            </div>
          </div>

          <div class="divider"></div>

          <h3 class="section-title">{{ t('settings.exclusionsLabel') }}</h3>
          <div class="input-field">
            <textarea
              v-model="excludeText"
              class="exclude-input"
              rows="3"
              :placeholder="t('settings.exclusionsLabel')"
            ></textarea>
          </div>

        </MemphisCard>
      </TabPanel>

      <TabPanel value="tags">
        <TagsView embedded />
      </TabPanel>

      <TabPanel value="time">
        <MemphisCard class="mb-3">
          <h3 class="section-title">{{ t('settings.timeSection.title') }}</h3>
          <div class="toggle-row mb-3">
            <button class="icon-toggle" :class="{ on: form.useNtp }" @click="form.useNtp = !form.useNtp" :aria-pressed="form.useNtp" :title="form.useNtp ? t('common.enabled') : t('common.disabled')">
              <Check v-if="form.useNtp" :size="18" /><X v-else :size="18" />
            </button>
            <span class="toggle-label"><strong>{{ t('settings.useNtp') }}</strong></span>
          </div>
          <div class="input-grid time-reference-grid">
            <div class="input-field"><label>{{ t('settings.timeServer') }} <SettingHelp :text="t('settings.timeServerHelp')" /></label><input v-model="form.timeServer" type="text" class="memphis-text-input" :placeholder="form.timeSourceMode === 'Http' ? 'https://…' : 'pool.ntp.org'" /></div>
            <div class="input-field">
              <label>{{ t('settings.timeSourceMode') }}</label>
              <select v-model="form.timeSourceMode" class="memphis-select"><option v-for="m in timeSourceModes" :key="m.value" :value="m.value">{{ m.label }}</option></select>
            </div>
            <div class="input-field"><label>{{ t('settings.timeAnomalyThresholdSeconds') }} <SettingHelp :text="t('settings.timeAnomalyThresholdHelp')" /></label><div class="unit-control"><InputNumber v-model="form.timeAnomalyThresholdSeconds" :min="30" /><span>{{ t('time.seconds.suffix') }}</span></div></div>
            <div class="input-field"><label>{{ t('settings.ntpEpsilonSeconds') }} <SettingHelp :text="t('settings.ntpEpsilonHelp')" /></label><div class="unit-control"><InputNumber v-model="form.ntpEpsilonSeconds" :min="1" /><span>{{ t('time.seconds.suffix') }}</span></div></div>
          </div>
        </MemphisCard>
        <MemphisCard class="mb-3">
          <h3 class="section-title">{{ t('settings.nightOwl') }}</h3>
          <div class="toggle-row night-owl-row">
            <button type="button" class="icon-toggle" :class="{ on: nightOwl }" :aria-pressed="nightOwl" :aria-label="t('settings.nightOwl')" :disabled="!activityDayLoaded || activityDaySaving" @click="saveActivityDay({ nightOwlMode: !nightOwl })"><Check v-if="nightOwl" :size="18" /><X v-else :size="18" /></button>
            <label for="night-owl-day-start">{{ t('settings.dayStart') }}</label><input id="night-owl-day-start" :value="dayStartTime" type="time" step="60" :disabled="!nightOwl || activityDaySaving" class="memphis-text-input" data-testid="day-start" @change="saveDayStart" />
          </div>
          <UiNotice v-if="activityDayError" tone="error">{{ t('settings.operationFailed', { message: activityDayError }) }} <button class="p-button p-button-secondary" @click="loadActivityDay">{{ t('common.retry') }}</button></UiNotice>
        </MemphisCard>
        <TimeAnomalyView embedded />
      </TabPanel>

      <!-- Database Tab -->
      <TabPanel value="database">
        <MemphisCard>
          <div class="checkbox-item">
            <button
              id="database-compression"
              type="button"
              role="switch"
              class="icon-toggle"
              :class="{ on: form.databaseCompressionEnabled }"
              :aria-checked="form.databaseCompressionEnabled"
              :aria-label="t('settings.database.compression')"
              aria-describedby="database-compression-help database-compression-restart"
              :disabled="!loaded || saving"
              @click="form.databaseCompressionEnabled = !form.databaseCompressionEnabled"
            >
              <Check v-if="form.databaseCompressionEnabled" :size="18" />
              <X v-else :size="18" />
            </button>
            <label for="database-compression">{{ t('settings.database.compression') }}</label>
          </div>
          <p id="database-compression-help" class="help-text">{{ t('settings.database.compressionHelp') }}</p>
          <p id="database-compression-restart" class="help-text">{{ t('settings.database.compressionRestart') }}</p>
          <div class="divider"></div>

          <DatabaseEncryptionCard />
          <div class="divider"></div>

          <h3 class="section-title">{{ t('settings.database.dataRetention') }}</h3>
          <div class="input-field">
            <label>
              {{ t('settings.retentionLabel') }}
              <SettingHelp :text="t('settings.retentionHelp')" />
            </label>
            <div class="unit-control"><InputNumber v-model="form.dataRetentionDays" :min="1" :placeholder="t('settings.retentionPlaceholder')" /><span>{{ t('common.day.suffix') }}</span></div>
          </div>

          <div class="divider"></div>

          <h3 class="section-title">{{ t('settings.database.operations') }}</h3>
          <UiNotice tone="warning">{{ t('settings.resetHelp') }}</UiNotice>
          <div class="button-row">
            <LegacyDatabaseImport @imported="loadDbStats" />
            <button class="icon-btn" @click="loadDbStats" :title="t('settings.refreshStats')" :aria-label="t('settings.refreshStats')">
              <RefreshCw :size="18" />
            </button>
            <button
              class="icon-btn secondary"
              @click="clearIconCache"
              :disabled="clearingIcons"
              :title="t('settings.database.clearIconCache')"
              :aria-label="t('settings.database.clearIconCache')"
            >
              <Image :size="18" :class="{ spin: clearingIcons }" />
            </button>
            <button
              class="icon-btn warning"
              @click="runCleanup"
              :disabled="cleaning || !loaded"
              :title="t('settings.cleanupNow')"
              :aria-label="t('settings.cleanupNow')"
            >
              <Trash2 :size="18" :class="{ spin: cleaning }" />
            </button>
            <Button
              v-if="!resetConfirm"
              :label="t('settings.deleteAll')"
              severity="danger"
              :disabled="!loaded || form.trackingEnabled" @click="resetConfirm = true"
            >
              <template #icon><Trash2 :size="16" /></template>
            </Button>
            <template v-else>
              <Button :label="t('settings.confirmDelete')" severity="danger" @click="runReset" :loading="resetting">
                <template #icon><Trash2 :size="16" /></template>
              </Button>
              <Button :label="t('settings.cancel')" severity="secondary" text @click="resetConfirm = false">
                <template #icon><X :size="16" /></template>
              </Button>
            </template>
          </div>

          <div v-if="dbStats" class="stats-table">
            <div class="stat-row">
              <span>{{ t('settings.dbStats.focusChanges') }}</span>
              <strong>{{ dbStats.focusChanges?.toLocaleString() }}</strong>
            </div>
            <div class="stat-row">
              <span>{{ t('settings.dbStats.windowSessions') }}</span>
              <strong>{{ dbStats.windowSessions?.toLocaleString() }}</strong>
            </div>
            <div class="stat-row">
              <span>{{ t('settings.dbStats.processSessions') }}</span>
              <strong>{{ dbStats.processSessions?.toLocaleString() }}</strong>
            </div>
            <div class="stat-row">
              <span>{{ t('settings.dbStats.mediaRecords') }}</span>
              <strong>{{ dbStats.mediaRecords }}</strong>
            </div>
          </div>

          <div v-if="iconCacheResult" class="ui-notice mt-3" :class="iconCacheTone">
            {{ iconCacheResult }}
          </div>
          <div v-if="cleanupResult" class="alert-banner success mt-3">
            {{ t('settings.cleanupDone', { focus: cleanupResult.deleted.focusChanges ?? 0, windows: (cleanupResult.deleted.windowSessions ?? 0) + (cleanupResult.deleted.windowSnapshots ?? 0), processes: (cleanupResult.deleted.processSessions ?? 0) + (cleanupResult.deleted.processSnapshots ?? 0), media: cleanupResult.deleted.mediaRecords ?? 0 }) }}
          </div>
          <div v-if="resetResult" class="alert-banner warning mt-3">
            {{ t('settings.resetDone') }}
          </div>
        </MemphisCard>
      </TabPanel>

      <!-- Third-Party Licenses Tab -->
      <TabPanel value="licenses">
        <MemphisCard>
          <h3 class="section-title">{{ t('licenses.pageTitle') }}</h3>
          <p class="license-intro">{{ t('licenses.description') }}</p>

          <div class="resource-grid">
            <a
              v-for="resource in thirdPartyResources"
              :key="resource.name"
              :href="resource.url"
              target="_blank"
              rel="noreferrer"
              class="resource-card"
            >
              <span class="resource-name">{{ resource.name }}</span>
              <span class="resource-license">{{ resource.license }}</span>
            </a>
          </div>

        </MemphisCard>
      </TabPanel>
      </TabPanels>
      </Tabs>
    </div>

    <!-- Save Button -->
    <div v-if="['tracking', 'time', 'database'].includes(activeTab)" class="save-section">
      <Button
        :label="t('settings.saveSettings')"
        size="large"
        @click="saveSettings"
        :loading="saving" :disabled="!loaded"
      >
        <template #icon><Check :size="16" /></template>
      </Button>
    </div>
  </div>
</template>

<script setup>
import { useActivityDay } from '../../composables/useActivityDay.js'
import UiNotice from '../../components/UiNotice.vue'
import LegacyDatabaseImport from '../components/LegacyDatabaseImport.vue'
import DatabaseEncryptionCard from '../../components/DatabaseEncryptionCard.vue'
import { switchUiStyle } from '../../composables/useUiEdition.js'
import { useFloatingMenuDismiss } from '../../composables/useFloatingMenuDismiss.js'
import { useSelectionFrame } from '../../composables/useSelectionFrame.js'
import { computed, ref, inject, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from '../../i18n/index.js'
import { useTheme } from '../composables/useTheme.js'
import { useSettingsTheme } from '../composables/useSettingsTheme.js'
import { useSettingsData } from '../../composables/useSettingsData.js'
import { thirdPartyResources } from '../../data/thirdPartyResources.js'
import MemphisCard from '../../components/MemphisCard.vue'
import TagsView from './Tags.vue'
import TimeAnomalyView from './TimeAnomaly.vue'
import ThemeOrb from '../components/ThemeOrb.vue'
import SettingHelp from '../components/SettingHelp.vue'
import Tabs from 'primevue/tabs'
import TabList from 'primevue/tablist'
import Tab from 'primevue/tab'
import TabPanels from 'primevue/tabpanels'
import TabPanel from 'primevue/tabpanel'
import InputNumber from 'primevue/inputnumber'
import Button from 'primevue/button'
import { ArrowRight, Clock, Grid, RefreshCw, Image, Trash2, X, Check, Plus, ChevronRight, Sun, Moon, SunMoon } from '@lucide/vue'

const apiBase = inject('apiBase')
const { t, locale, setLocale } = useI18n()
const theme = useTheme()
function onUiStyleChange(value) {
  if (value === 'classic') {
    switchUiStyle('classic')
    return
  }
  theme.setUiStyle(value)
}
const {
  nightOwl, dayStartTime, effectiveDayStart, activityDayLoaded, activityDaySaving,
  activityDayError, saveActivityDay, loadActivityDay,
} = useActivityDay()
async function saveDayStart(event) {
  const value = event.target.value
  if (/^\d{2}:\d{2}$/.test(value)) {
    const [hours, minutes] = value.split(':').map(Number)
    await saveActivityDay({ dayStartMinutes: hours * 60 + minutes })
  }
  event.target.value = dayStartTime.value
}
const route = useRoute()
const router = useRouter()
const {
  uiStyle, colorMode, systemPrefersDark, fluentOpacity, isDark, isScheduled,
  scheduleLightStart, scheduleDarkStart, lightTheme, darkTheme, pageTransition,
  customColorKeys, visiblePaletteModes, openCustomPalettes, customDrafts, customSaved,
  languages, lightThemes, darkThemes, selectTheme, themePreviewColors,
  customDraftValid, customPreview, saveCustomScheme,
} = useSettingsTheme(theme)

const sliderOpacity = ref(fluentOpacity.value)
let draggingOpacity = false

watch(fluentOpacity, (val) => {
  if (!draggingOpacity) sliderOpacity.value = val
})

function stopOpacityDrag() {
  if (!draggingOpacity) return
  draggingOpacity = false
  delete document.documentElement.dataset.draggingOpacity
  window.removeEventListener('pointerup', stopOpacityDrag)
  window.removeEventListener('pointercancel', stopOpacityDrag)
  const rounded = Math.max(0, Math.min(100, Math.round(sliderOpacity.value)))
  sliderOpacity.value = rounded
  theme.setFluentOpacity(rounded)
}

function startOpacityDrag() {
  if (draggingOpacity) return
  draggingOpacity = true
  document.documentElement.dataset.draggingOpacity = '1'
  window.addEventListener('pointerup', stopOpacityDrag, { once: true })
  window.addEventListener('pointercancel', stopOpacityDrag, { once: true })
}

function onOpacityInput(event) {
  const val = Number(event.target.value)
  if (!Number.isFinite(val)) return
  sliderOpacity.value = val
  event.target.style.setProperty('--control-value', String(val))
  theme.previewFluentOpacity(val)
}

function onOpacityChange(event) {
  const rounded = Math.max(0, Math.min(100, Math.round(Number(event.target.value))))
  sliderOpacity.value = rounded
  theme.setFluentOpacity(rounded)
  stopOpacityDrag()
}

function onOpacityKeydown(event) {
  const deltas = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }
  let next = null
  if (event.key in deltas) next = Math.round(sliderOpacity.value) + deltas[event.key]
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = 100
  if (next === null) return
  event.preventDefault()
  const clamped = Math.max(0, Math.min(100, next))
  sliderOpacity.value = clamped
  theme.setFluentOpacity(clamped)
}

onBeforeUnmount(stopOpacityDrag)

const lastNonScheduleMode = ref(colorMode.value === 'schedule' ? 'system' : colorMode.value)
watch(colorMode, (mode) => {
  if (mode !== 'schedule') lastNonScheduleMode.value = mode
})
function toggleSchedule() {
  theme.setColorMode(isScheduled.value ? lastNonScheduleMode.value : 'schedule')
}
function onScheduleTimeChange(kind, event) {
  const val = event.target.value
  if (!/^\d{2}:\d{2}$/.test(val)) return
  if (kind === 'light') theme.setScheduleLightStart(val)
  else theme.setScheduleDarkStart(val)
}

const themeMenuRef = ref(null)
const themeMenuOpen = ref(false)
const colorModeOptions = computed(() => [
  {
    value: 'system',
    label: t('settings.appearance.mode.system'),
    sublabel: systemPrefersDark.value
      ? t('settings.appearance.mode.systemCurrentDark')
      : t('settings.appearance.mode.systemCurrentLight'),
  },
  {
    value: 'schedule',
    label: t('settings.appearance.mode.schedule'),
    sublabel: `${scheduleLightStart.value} – ${scheduleDarkStart.value}`,
  },
  { value: 'light', label: t('settings.appearance.mode.light') },
  { value: 'dark', label: t('settings.appearance.mode.dark') },
])
const currentModePrimaryLabel = computed(() => t(`settings.appearance.mode.${colorMode.value}`))
const currentModeSubLabel = computed(() => {
  if (colorMode.value !== 'system' && colorMode.value !== 'schedule') return ''
  return isDark.value
    ? t('settings.appearance.mode.systemCurrentDark')
    : t('settings.appearance.mode.systemCurrentLight')
})
const scheduleStatusText = computed(() =>
  isDark.value
    ? t('settings.appearance.schedule.nextLight', { time: scheduleLightStart.value })
    : t('settings.appearance.schedule.nextDark', { time: scheduleDarkStart.value })
)
function chooseColorMode(mode) {
  theme.setColorMode(mode)
  themeMenuOpen.value = false
}
useFloatingMenuDismiss({
  rootRef: themeMenuRef,
  isVisible: () => themeMenuOpen.value,
  onEscape: () => { themeMenuOpen.value = false },
  onClose: () => { themeMenuOpen.value = false },
})
const validTabs = new Set(['appearance', 'tracking', 'tags', 'time', 'database', 'licenses'])
const activeTab = ref(validTabs.has(String(route.query.section)) ? String(route.query.section) : 'appearance')
const settingsTabFrameEl = ref(null)
const settingsTabListHost = computed(() => settingsTabFrameEl.value?.parentElement || null)
const { style: settingsTabFrameStyle, reset: updateSettingsTabFrame } = useSelectionFrame(
  settingsTabListHost,
  '.p-tab',
  '.p-tab[aria-selected="true"]'
)

watch(activeTab, value => {
  const nextQuery = { ...route.query, section: value === 'appearance' ? undefined : value }
  const currentSection = validTabs.has(String(route.query.section)) ? String(route.query.section) : 'appearance'
  if (currentSection !== value) router.replace({ query: nextQuery })
  nextTick(updateSettingsTabFrame)
})

watch([locale, uiStyle], () => {
  nextTick(updateSettingsTabFrame)
})

watch(() => route.query.section, section => {
  const nextTab = validTabs.has(String(section)) ? String(section) : 'appearance'
  if (activeTab.value !== nextTab) activeTab.value = nextTab
})

const {
  loaded, feedback, feedbackTone, iconCacheTone, form, timeSourceModes, excludeText, saving, cleaning, clearingIcons,
  dbStats, cleanupResult, iconCacheResult, resetConfirm, resetting, resetResult,
  statusClass, statusText, loadSettings, saveSettings, loadDbStats,
  runCleanup, clearIconCache, runReset,
} = useSettingsData({ apiBase, t })
const initialRenderReady = ref(false)

onMounted(async () => {
  await loadSettings()
  await loadDbStats()
  initialRenderReady.value = true
})


</script>

<style lang="scss" scoped src="../styles/views/settings.scss"></style>
