<!--
  AOSP Wallpaper & Style / Material Design 3 circular color orb.
  Follows AOSP ThemePicker geometry:
  - Top semicircle (180°): Primary
  - Bottom-left quadrant (90°): Secondary
  - Bottom-right quadrant (90°): Tertiary
  Supports an optional AOSP-style centered checkmark badge when selected.
-->
<template>
  <svg
    class="palette-orb"
    :class="{ 'is-selected': selected }"
    viewBox="0 0 40 40"
    aria-hidden="true"
  >
    <!-- Top semicircle: Primary -->
    <path d="M2.5 20 A17.5 17.5 0 0 1 37.5 20 Z" :fill="safeColors[0]" />
    <!-- Bottom-left quadrant: Secondary -->
    <path d="M20 20 L20 37.5 A17.5 17.5 0 0 1 2.5 20 Z" :fill="safeColors[1]" />
    <!-- Bottom-right quadrant: Tertiary -->
    <path d="M20 20 L37.5 20 A17.5 17.5 0 0 1 20 37.5 Z" :fill="safeColors[2]" />
    <circle cx="20" cy="20" r="17.5" class="orb-outline" />
    <g v-if="selected" class="orb-check-badge">
      <circle cx="20" cy="20" r="8.2" class="orb-check-bg" />
      <path
        d="M16.2 20.1 L18.8 22.7 L24 17.4"
        class="orb-check-mark"
      />
    </g>
  </svg>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  colors: { type: Array, default: () => ['#6750A4', '#625B71', '#7D5260'] },
  selected: { type: Boolean, default: false },
})

const safeColors = computed(() => [0, 1, 2].map(index =>
  /^#[0-9a-f]{6}$/i.test(String(props.colors[index] || '')) ? props.colors[index] : '#777777'))
</script>

<style scoped>
.palette-orb {
  display: block;
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  overflow: visible;
}

.orb-outline {
  fill: none;
  stroke: color-mix(in oklab, var(--text-color) 18%, transparent);
  stroke-width: 1.25;
}

.orb-check-bg {
  fill: var(--surface-card, #ffffff);
  stroke: var(--primary-color);
  stroke-width: 1.5;
}

.orb-check-mark {
  fill: none;
  stroke: var(--primary-color);
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
