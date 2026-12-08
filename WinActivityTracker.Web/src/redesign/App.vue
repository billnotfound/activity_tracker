<!--
  Root Vue component — Dual Design-System Navigation Shell (Fluent 2 & Material Design 3).
-->
<template>
  <div id="app" class="app-shell">
    <header class="app-header">
      <div class="header-container">
        <router-link to="/" class="brand-link" aria-label="WinActivityTracker">
          <span class="brand-icon-wrap" aria-hidden="true">
            <span v-html="brandIconRaw" class="brand-icon"></span>
          </span>
          <span class="brand-text">Activity Tracker</span>
        </router-link>

        <nav ref="navMenuRef" class="header-nav" aria-label="Primary">
          <div class="nav-sliding-frame" :style="navFrameStyle" aria-hidden="true"></div>
          <router-link
            class="nav-item"
            to="/"
            :class="{ active: $route.path === '/' }"
            :aria-current="$route.path === '/' ? 'page' : undefined"
          >
            <LayoutDashboard :size="17" aria-hidden="true" class="nav-icon" />
            <span>{{ t('nav.dashboard') }}</span>
          </router-link>
          <router-link
            class="nav-item"
            to="/history"
            :class="{ active: $route.path === '/history' }"
            :aria-current="$route.path === '/history' ? 'page' : undefined"
          >
            <History :size="17" aria-hidden="true" class="nav-icon" />
            <span>{{ t('nav.history') }}</span>
          </router-link>
          <router-link
            class="nav-item"
            to="/settings"
            :class="{ active: $route.path === '/settings' }"
            :aria-current="$route.path === '/settings' ? 'page' : undefined"
          >
            <Settings :size="17" aria-hidden="true" class="nav-icon" />
            <span>{{ t('nav.settings') }}</span>
          </router-link>
        </nav>

        <div class="header-actions">
          <button
            type="button"
            class="theme-toggle"
            @click="toggleDark"
            :title="isDark ? t('app.lightMode') : t('app.darkMode')"
            :aria-label="isDark ? t('app.lightMode') : t('app.darkMode')"
            :aria-pressed="isDark"
          >
            <Transition name="theme-icon-morph" mode="out-in">
              <Sun v-if="isDark" key="sun" :size="18" aria-hidden="true" />
              <Moon v-else key="moon" :size="18" aria-hidden="true" />
            </Transition>
          </button>
        </div>
      </div>
    </header>

    <main class="main-content memphis-background">
      <div class="page-container">
        <router-view v-slot="{ Component, route: viewRoute }">
          <PageTransition v-if="Component" :component="Component" :route-key="viewRoute.path" :page-transition="pageTransition" />
        </router-view>
      </div>
    </main>

    <DatabaseUnlock />
  </div>
</template>

<script setup>
import { useI18n } from '../i18n/index.js'
import { useTheme } from './composables/useTheme.js'
import { useSelectionFrame } from '../composables/useSelectionFrame.js'
import { useRoute } from 'vue-router'
import { watch, computed, ref, nextTick } from 'vue'
import PageTransition from '../components/PageTransition.vue'
import DatabaseUnlock from '../components/DatabaseUnlock.vue'
import { Sun, Moon, LayoutDashboard, History, Settings } from '@lucide/vue'
import timerIconRaw from '../ico/timer.svg?raw'
import settingsIconRaw from '../ico/settings.svg?raw'

const { t, locale } = useI18n()
const { uiStyle, isDark, toggleDark, activeTheme, overrides, pageTransition } = useTheme()
const route = useRoute()
const navMenuRef = ref(null)
const { style: navFrameStyle, reset: updateNavFrame } = useSelectionFrame(navMenuRef, '.nav-item', '.nav-item.active')

watch([() => route.path, locale, uiStyle], () => {
  nextTick(updateNavFrame)
})

const brandIconRaw = computed(() => {
  return route.path === '/settings' ? settingsIconRaw : timerIconRaw
})

function updateFavicon(path) {
  const isSettings = path === '/settings'
  const svgRaw = isSettings ? settingsIconRaw : timerIconRaw

  const dark = document.documentElement.classList.contains('dark-mode')
  const strokeColor = dark
    ? '#ffffff'
    : getComputedStyle(document.documentElement).getPropertyValue('--primary-color').trim() || '#0067C0'
  const svgContent = svgRaw.replace(/stroke:\s*currentColor/g, 'stroke: ' + strokeColor)
  const dataUri = 'data:image/svg+xml,' + encodeURIComponent(svgContent)

  const favicon = document.getElementById('favicon')
  if (favicon) {
    favicon.type = 'image/svg+xml'
    favicon.href = dataUri
  }
  const shortcutIcon = document.getElementById('shortcut-icon')
  if (shortcutIcon) {
    shortcutIcon.type = 'image/svg+xml'
    shortcutIcon.href = dataUri
  }
}

watch([() => route.path, isDark, activeTheme, uiStyle, overrides], () => {
  updateFavicon(route.path)
}, { immediate: true, flush: 'post' })
</script>

<style lang="scss" scoped>
.app-header {
  position: sticky;
  top: 0;
  z-index: 1000;
  background-color: var(--nav-bg);
  background-image: var(--nav-acrylic-noise, none);
  background-size: 128px 128px;
  backdrop-filter: var(--nav-blur);
  border-bottom: var(--nav-border);
  transition: border-color var(--motion-normal) var(--motion-standard);
}

.header-container {
  max-width: var(--page-max-width);
  margin-inline: auto;
  padding-inline: 24px;
  min-height: var(--navbar-height);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}

.brand-link {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  text-decoration: none;
  color: var(--text-color);
  padding: 6px 10px 6px 6px;
  border-radius: var(--radius-md);
  flex-shrink: 0;
  transition: background-color var(--motion-fast) var(--motion-standard);

  &:hover {
    background: var(--state-hover);
  }
}

.brand-icon-wrap {
  width: 34px;
  height: 34px;
  border-radius: var(--radius-control);
  background: var(--primary-container);
  color: var(--on-primary-container);
  display: grid;
  place-items: center;
  transition:
    border-radius var(--motion-normal) var(--motion-standard),
    background-color var(--motion-normal) var(--motion-standard);
}

.brand-icon {
  width: 20px;
  height: 20px;
  display: block;

  :deep(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }
}

.brand-text {
  font-family: var(--ui-font-display);
  font-weight: 600;
  font-size: 0.98rem;
  letter-spacing: -0.01em;
  white-space: nowrap;
}

.header-nav {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
}

.nav-sliding-frame {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: var(--radius-control);
  background: var(--state-hover);
  pointer-events: none;
  z-index: 0;
  transition:
    left 260ms var(--motion-decel),
    top 260ms var(--motion-decel),
    width 260ms var(--motion-decel),
    height 260ms var(--motion-decel),
    border-radius var(--motion-normal) var(--motion-standard);
}

.nav-item {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: var(--radius-control);
  color: var(--text-color-secondary);
  text-decoration: none;
  font-weight: 500;
  font-size: 0.9rem;
  white-space: nowrap;
  transition:
    background-color var(--motion-fast) var(--motion-standard),
    color var(--motion-fast) var(--motion-standard),
    border-radius var(--motion-normal) var(--motion-standard);

  &:hover:not(.active) {
    background: var(--state-hover);
    color: var(--text-color);
  }

  &.active {
    color: var(--text-color);
    font-weight: 600;
  }
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.theme-toggle {
  width: 36px;
  height: 36px;
  border-radius: var(--radius-button);
  border: 1px solid var(--control-border);
  border-bottom-color: var(--control-border-bottom);
  background: var(--control-bg);
  color: var(--text-color);
  cursor: pointer;
  display: grid;
  place-items: center;
  transition:
    background-color var(--motion-fast) var(--motion-standard),
    border-color var(--motion-fast) var(--motion-standard),
    border-radius var(--motion-normal) var(--motion-standard),
    transform 100ms ease;

  &:hover {
    background: var(--control-bg-hover);
    color: var(--primary-color);
  }

  &:active {
    transform: scale(0.94);
  }
}

.theme-icon-morph-enter-active,
.theme-icon-morph-leave-active {
  transition:
    opacity 150ms var(--motion-standard),
    transform 220ms var(--motion-decel);
}

.theme-icon-morph-enter-from {
  opacity: 0;
  transform: rotate(-75deg) scale(0.55);
}

.theme-icon-morph-leave-to {
  opacity: 0;
  transform: rotate(75deg) scale(0.55);
}

.main-content {
  max-width: var(--page-max-width);
  margin-inline: auto;
  padding: 28px 24px 48px;
  min-height: calc(100dvh - var(--navbar-height));
}

.page-container {
  position: relative;
  width: 100%;
  min-height: 400px;
}

@media (max-width: 820px) {
  .header-container {
    flex-wrap: wrap;
    padding: 10px 16px;
    gap: 10px;
  }

  .brand-text {
    display: none;
  }

  .header-nav {
    order: 3;
    width: 100%;
    justify-content: center;
    padding-top: 4px;
    border-top: 1px solid color-mix(in oklab, var(--border-color) 45%, transparent);
  }

  .nav-item {
    padding: 7px 12px;
    font-size: 0.85rem;
  }

  .main-content {
    padding: 18px 14px 36px;
  }
}

@media (forced-colors: active) {
  .nav-item.active {
    outline: 2px solid Highlight;
  }
}
</style>
