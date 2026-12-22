<!--
  Root Vue component — Memphis style navbar + router-view with page transitions.
  Theme classes (theme-* / dark-mode) are applied to <html> by useTheme().
-->
<template>
  <div id="app">
    <WallpaperBackdrop />

    <nav class="memphis-navbar">
      <div class="navbar-container">
        <div class="navbar-brand">
          <div class="brand-deco"></div>
          <router-link to="/" class="brand-link">
            <span v-html="brandIconRaw" class="brand-icon"></span>
          </router-link>
        </div>
        <div
          class="navbar-menu"
          ref="navMenuRef"
          :style="navMagneticStyle"
          @pointermove="onNavMouseMove"
          @pointerleave="releaseNavAttraction"
        >
          <div class="nav-frame" :style="navFrameStyle" :class="{ attracted: navAttracted }"></div>
          <router-link
            class="nav-item"
            data-nav-key="dashboard"
            to="/"
            :class="{ active: $route.path === '/' }"
            @focus="focusNavItem($event.currentTarget)"
            @pointerenter="pageTransitionRef?.preloadRoute('/')"
          >
            {{ t('nav.dashboard') }}
          </router-link>
          <router-link
            class="nav-item"
            data-nav-key="history"
            to="/history"
            :class="{ active: $route.path === '/history' }"
            @focus="focusNavItem($event.currentTarget)"
            @pointerenter="pageTransitionRef?.preloadRoute('/history')"
          >
            {{ t('nav.history') }}
          </router-link>
          <router-link
            class="nav-item"
            data-nav-key="settings"
            to="/settings"
            :class="{ active: $route.path === '/settings' }"
            @focus="focusNavItem($event.currentTarget)"
            @pointerenter="pageTransitionRef?.preloadRoute('/settings')"
          >
            {{ t('nav.settings') }}
          </router-link>
        </div>
        <div class="navbar-actions">
          <AppUpdateNotice variant="nav" />
          <button
            class="theme-toggle"
            @click="toggleDark($event)"
            :title="isDark ? t('app.lightMode') : t('app.darkMode')"
            :aria-label="isDark ? t('app.lightMode') : t('app.darkMode')"
            :aria-pressed="isDark"
          >
            <component :is="isDark ? Sun : Moon" :size="20" aria-hidden="true" />
          </button>
        </div>
      </div>
    </nav>

    <div class="page-color-wash" aria-hidden="true"></div>

    <main class="main-content memphis-background">
      <div class="page-container">
        <router-view v-slot="{ Component, route: viewRoute }">
          <PageTransition
            v-if="Component"
            ref="pageTransitionRef"
            :component="Component"
            :route-key="viewRoute.path"
            :page-transition="pageTransition"
            :preloaders="routePreloaders"
            motion-style="classic"
          />
        </router-view>
      </div>
    </main>

    <DatabaseUnlock />
  </div>
</template>

<script setup>
import { useI18n } from './i18n/index.js'
import { useTheme } from './composables/useTheme.js'
import { useSelectionFrame } from './composables/useSelectionFrame.js'
import { useRoute } from 'vue-router'
import { watch, onMounted, onBeforeUnmount, nextTick, ref, computed } from 'vue'
import PageTransition from './components/PageTransition.vue'
import WallpaperBackdrop from './components/WallpaperBackdrop.vue'
import AppUpdateNotice from './components/AppUpdateNotice.vue'
import DatabaseUnlock from './components/DatabaseUnlock.vue'
import { Sun, Moon } from '@lucide/vue'
import timerIconRaw from './ico/timer.svg?raw'
import settingsIconRaw from './ico/settings.svg?raw'

const { t, locale } = useI18n()
const { isDark, appliedIsDark, themeRevision, toggleDark, activeTheme, overrides, pageTransition } = useTheme()
const route = useRoute()
const pageTransitionRef = ref(null)

const routePreloaders = {
  '/': () => import('./views/Dashboard.vue'),
  '/history': () => import('./views/History.vue'),
  '/settings': () => import('./views/Settings.vue'),
}

// Brand icon raw SVG content changes based on current route
const brandIconRaw = computed(() => {
  const path = route.path
  if (path === '/settings') {
    return settingsIconRaw
  }
  return timerIconRaw
})

// Update favicon based on route and dark mode
function updateFavicon(path) {
  const isSettings = path === '/settings'
  const svgRaw = isSettings ? settingsIconRaw : timerIconRaw

  const dark = document.documentElement.classList.contains('dark-mode')
  const strokeColor = dark
    ? '#ffffff'
    : getComputedStyle(document.documentElement).getPropertyValue('--primary-color').trim() || '#6B7FD7'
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

// Dynamic favicon based on route and applied dark mode
watch([() => route.path, appliedIsDark, themeRevision, activeTheme, overrides], () => {
  updateFavicon(route.path)
}, { immediate: true, flush: 'post' })

const navMenuRef = ref(null)
const {
  style: navFrameStyle,
  hovered: navAttracted,
  magneticOffset: navMagneticOffset,
  hover: onNavMouseMove,
  reset: releaseNavAttraction,
  syncActive: syncNavActive,
  select: focusNavItem,
} = useSelectionFrame(navMenuRef, '.nav-item', '.nav-item.active', { magnetX: 5, magnetY: 2.4 })

const navMagneticStyle = computed(() => ({
  '--mag-x': `${navMagneticOffset.value.x.toFixed(2)}px`,
  '--mag-y': `${navMagneticOffset.value.y.toFixed(2)}px`,
}))

watch([() => route.path, locale], () => {
  syncNavActive()
})
</script>

<style lang="scss" scoped>
.memphis-navbar {
  background: color-mix(in srgb, var(--surface-card) var(--surface-nav-alpha, 100%), transparent);
  backdrop-filter: var(--surface-nav-blur, none);
  border-bottom: 2px solid var(--border-color);
  position: sticky;
  top: 0;
  z-index: 1000;
  transition: background-color 0.25s ease, border-color 0.25s ease;
}

.navbar-container {
  max-width: 1400px;
  margin: 0 auto;
  padding: 0 24px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  height: 64px;
  gap: 16px;

  @media (max-width: 768px) {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    height: auto;
    min-height: 64px;
    padding: 12px 16px;
    gap: 12px;
  }
}

.navbar-brand {
  justify-self: start;
  position: relative;

  .brand-deco {
    position: absolute;
    top: -6px;
    left: -6px;
    width: 12px;
    height: 12px;
    background: var(--accent-color);
    clip-path: polygon(50% 0%, 100% 100%, 0% 100%);
    opacity: 0;
    transition: opacity 0.3s;
  }

  .brand-link {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-color);
    text-decoration: none;
    padding: 6px 12px;
    border: 2px solid transparent;
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
    transition: all 0.3s ease;

    .brand-icon {
      width: 28px;
      height: 28px;
      display: block;
      color: var(--primary-color);
      transition: color 0.3s;

      :deep(svg) {
        display: block;
        width: 100%;
        height: 100%;
      }
    }

    .dark-mode & .brand-icon {
      color: #ffffff;
    }

    &:hover {
      border-color: var(--primary-color);
      transform: translateY(-2px);

      & + .brand-deco {
        opacity: 1;
      }
    }
  }

  &:hover .brand-deco {
    opacity: 1;
  }
}

.navbar-menu {
  justify-self: center;
  position: relative;
  display: flex;
  gap: 4px;

  @media (max-width: 768px) {
    flex-wrap: wrap;
    gap: 2px;
    width: 100%;
    order: 3;
    justify-content: center;
  }
}

.nav-frame {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  border: var(--frame-width) solid var(--line-strong);
  pointer-events: none;
  box-shadow: 0 0 0 transparent;
  z-index: 0;
  transition:
    left 0.34s cubic-bezier(0.22, 0.72, 0.18, 1),
    width 0.3s cubic-bezier(0.22, 0.72, 0.18, 1),
    transform 0.14s cubic-bezier(0.22, 0.72, 0.18, 1),
    box-shadow 0.16s cubic-bezier(0.22, 0.72, 0.18, 1),
    border-color 0.14s ease-out;
  will-change: left, width, transform;
}

.nav-frame.attracted {
  border-color: var(--text-color);
  transform: translate3d(var(--mag-x, 0px), calc(-2px + var(--mag-y, 0px)), 0);
  box-shadow: 4px 4px 0 color-mix(in srgb, var(--primary-color) 80%, transparent);
}

.nav-item {
  position: relative;
  z-index: 1;
  padding: 10px 18px;
  color: var(--text-color);
  text-decoration: none;
  font-weight: 600;
  font-size: 0.9rem;
  border: 2px solid transparent;
  background: transparent;
  transition:
    transform 0.14s cubic-bezier(0.22, 0.72, 0.18, 1),
    color 0.14s ease-out;
  will-change: transform;

  @media (max-width: 768px) {
    padding: 8px 12px;
    font-size: 0.8rem;
  }

  &[data-frame-hovered='true'] {
    transform: translate3d(var(--mag-x, 0px), calc(-2px + var(--mag-y, 0px)), 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .nav-frame,
  .nav-item { transition-duration: 0.01ms; }
}

.navbar-actions {
  justify-self: end;
  display: flex;
  align-items: center;
  gap: 10px;
}

.theme-toggle {
  width: 40px;
  height: 40px;
  border: 2px solid var(--border-color);
  background: transparent;
  color: var(--text-color);
  cursor: pointer;
  font-size: 1.1rem;
  transition: all 0.3s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;

  // Small accent dot - only show on hover
  &::before {
    content: '';
    position: absolute;
    top: -4px;
    right: -4px;
    width: 8px;
    height: 8px;
    background: var(--accent-color);
    border-radius: 50%;
    opacity: 0;
    transition: opacity 0.3s;
  }

  &:hover {
    border-color: var(--primary-color);
    transform: translateY(-2px);

    &::before {
      opacity: 1;
    }
  }

  &:active {
    transform: translateY(0);
  }
}

.main-content {
  max-width: 1400px;
  margin: 0 auto;
  padding: 32px 24px;
  min-height: calc(100vh - 64px);

  @media (max-width: 768px) {
    padding: 16px 12px;
  }
}

.page-color-wash {
  // Tints the page ground only. A negative layer keeps cards, inputs and
  // charts on their real surface color instead of washing them as well.
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: var(--primary-color);
  opacity: 0.04;
  transition: background-color 0.3s ease;
}

.page-container {
  position: relative;
  width: 100%;
  min-height: 400px;
}

// Dark mode - subtle glow only on interaction
.dark-mode {
  .nav-item:hover,
  .theme-toggle:hover,
  .brand-link:hover {
    box-shadow: 0 0 8px color-mix(in srgb, var(--primary-color) 30%, transparent);
  }
}
</style>
