// Dual Design-System Theme Configuration (Fluent 2 + Material Design 3)
// Single source of truth for design systems and color palettes.
// Runtime surface tokens are derived dynamically in useTheme.js so every
// accent palette harmonizes with both Windows 11 Fluent and Material You (MD3).

export const UI_STYLES = {
  fluent: {
    id: 'fluent',
    name: 'Fluent',
    badge: 'Windows 11',
  },
  md3: {
    id: 'md3',
    name: 'Material 3',
    badge: 'Material You',
  },
}

export const DEFAULT_UI_STYLE = 'fluent'

// ---------- Light Palettes ----------

export const fluentAzure = {
  'primary-color': '#0067C0',
  'secondary-color': '#0F7B6C',
  'accent-color': '#744DA9',
}

export const md3Violet = {
  'primary-color': '#6750A4',
  'secondary-color': '#625B71',
  'accent-color': '#7D5260',
}

export const sageMist = {
  'primary-color': '#2E7D5B',
  'secondary-color': '#3D7A80',
  'accent-color': '#8C6239',
}

export const amberClay = {
  'primary-color': '#B85D3B',
  'secondary-color': '#2A7B76',
  'accent-color': '#C08435',
}

export const roseQuartz = {
  'primary-color': '#A8446C',
  'secondary-color': '#5268B5',
  'accent-color': '#2E8577',
}

// ヰ世界情緒（isekaijoucho.kamitsubaki.jp）角色浅色主题：
// 主色取自裙摆与向日葵饰物的向日葵金，辅色取自宽袖内衬与苍绿穹顶的青碧色，
// 点缀色取自长袜与向日葵叶的深橄榄苔绿，底色与文字沿用官网纯白画廊与 #171818 炭黑。
export const isekaijouchoLight = {
  'primary-color': '#B09117',
  'secondary-color': '#367F85',
  'accent-color': '#646A3E',
}

// ---------- Dark Palettes ----------

export const fluentDark = {
  'primary-color': '#60CDFF',
  'secondary-color': '#6CCB5F',
  'accent-color': '#C3A6FF',
}

export const md3Dark = {
  'primary-color': '#D0BCFF',
  'secondary-color': '#CCC2DC',
  'accent-color': '#EFB8C8',
}

export const githubDark = {
  'primary-color': '#58A6FF',
  'secondary-color': '#79C0FF',
  'accent-color': '#A371F7',
}

export const emeraldDark = {
  'primary-color': '#6DD5A0',
  'secondary-color': '#7CCCE0',
  'accent-color': '#F2B880',
}

export const kafDark = {
  'primary-color': '#FEB4C1',
  'secondary-color': '#9FAEEB',
  'accent-color': '#D4A5E8',
}

export const THEMES = {
  'fluent-azure': {
    id: 'fluent-azure',
    name: 'Azure',
    description: 'Clean Windows cobalt blue with teal and violet accents',
    isDark: false,
    colors: fluentAzure,
  },
  'md3-violet': {
    id: 'md3-violet',
    name: 'Material Violet',
    description: 'Signature Material You baseline violet and plum tones',
    isDark: false,
    colors: md3Violet,
  },
  'sage-mist': {
    id: 'sage-mist',
    name: 'Sage Mist',
    description: 'Calm botanical sage green with muted slate teal',
    isDark: false,
    colors: sageMist,
  },
  'amber-clay': {
    id: 'amber-clay',
    name: 'Warm Clay',
    description: 'Warm terracotta paired with deep ocean teal',
    isDark: false,
    colors: amberClay,
  },
  'rose-quartz': {
    id: 'rose-quartz',
    name: 'Rose Quartz',
    description: 'Soft roseberry with crisp periwinkle highlights',
    isDark: false,
    colors: roseQuartz,
  },
  'isekaijoucho': {
    id: 'isekaijoucho',
    name: 'IsekaiJoucho',
    description: 'Sunflower gold, verdigris teal and moss olive on sunlit gallery ivory',
    isDark: false,
    colors: isekaijouchoLight,
    surfaceOverrides: {
      fluent: {
        'surface-ground': '#F6F7F5',
        'surface-card': '#FFFFFF',
        'surface-elevated': '#FCFDFB',
        'surface-100': '#F5F6F2',
        'surface-200': '#E9EBE4',
        'surface-300': '#D1D4C9',
        'text-color': '#171818',
        'text-color-secondary': '#545852',
        'border-color': '#E1E3DC',
        'primary-container': '#F8F3DC',
        'on-primary-container': '#5C4B0E',
        'secondary-container': '#E4F0F1',
        'on-secondary-container': '#215156',
        'settings-input-text': '#171818',
      },
      md3: {
        'surface-ground': '#FFFFFF',
        'surface-card': '#F7F7F3',
        'surface-elevated': '#FFFFFF',
        'surface-100': '#EFEFE9',
        'surface-200': '#E5E6DD',
        'surface-300': '#C9CCC0',
        'text-color': '#171818',
        'text-color-secondary': '#4F534C',
        'border-color': '#D7D9CE',
        'primary-container': '#F3ECCB',
        'on-primary-container': '#5C4B0E',
        'secondary-container': '#DDECEE',
        'on-secondary-container': '#215156',
        'settings-input-bg': '#FFFFFF',
        'settings-input-text': '#171818',
        'settings-input-placeholder': '#696E65',
      },
    },
  },
  'fluent-dark': {
    id: 'fluent-dark',
    name: 'Fluent Sky',
    description: 'Windows 11 dark sky blue with luminous mint and lilac',
    isDark: true,
    colors: fluentDark,
  },
  'md3-dark': {
    id: 'md3-dark',
    name: 'Material Night',
    description: 'Material Design 3 dark lavender and soft rose accents',
    isDark: true,
    colors: md3Dark,
  },
  'github-dark': {
    id: 'github-dark',
    name: 'GitHub Dark',
    description: 'Calm crisp blue with subtle purple highlights',
    isDark: true,
    colors: githubDark,
  },
  'emerald-dark': {
    id: 'emerald-dark',
    name: 'Emerald Night',
    description: 'Fresh mint emerald with cyan and warm sand accents',
    isDark: true,
    colors: emeraldDark,
  },
  'kaf-dark': {
    id: 'kaf-dark',
    name: 'Kaf',
    description: 'Powder pink, periwinkle and soft orchid on deep charcoal',
    isDark: true,
    colors: kafDark,
  },
}

// Map legacy saved theme IDs from older versions so upgrades stay seamless
export const LEGACY_THEME_MAP = {
  'memphis-80s': 'amber-clay',
  'memphis-modern': 'fluent-azure',
  'prism-light': 'rose-quartz',
  'garden-mist': 'sage-mist',
  'memphis-dark': 'fluent-dark',
}

export const DEFAULT_LIGHT_THEME = 'fluent-azure'
export const DEFAULT_DARK_THEME = 'fluent-dark'

// Per-design-system baseline defaults when no wallpaper dynamic color is active.
export const STYLE_DEFAULT_THEMES = {
  fluent: { light: 'fluent-azure', dark: 'fluent-dark' },
  md3: { light: 'md3-violet', dark: 'md3-dark' },
}

// Clear semantic i18n keys for preset labels & descriptions.
export const THEME_I18N_KEYS = {
  'wallpaper-light': 'settings.appearance.preset.wallpaper',
  'wallpaper-dark': 'settings.appearance.preset.wallpaper',
  'fluent-azure': 'settings.appearance.preset.fluentAzure',
  'md3-violet': 'settings.appearance.preset.md3Violet',
  'sage-mist': 'settings.appearance.preset.sageMist',
  'amber-clay': 'settings.appearance.preset.amberClay',
  'rose-quartz': 'settings.appearance.preset.roseQuartz',
  'isekaijoucho': 'settings.appearance.preset.isekaijoucho',
  'fluent-dark': 'settings.appearance.preset.fluentDark',
  'md3-dark': 'settings.appearance.preset.md3Dark',
  'github-dark': 'settings.appearance.preset.githubDark',
  'emerald-dark': 'settings.appearance.preset.emeraldDark',
  'kaf-dark': 'settings.appearance.preset.kafDark',
}

// Semantic status colors tuned for readability in both light and dark modes
export const STATUS_COLORS = {
  light: {
    'success-color': '#107C41',
    'warning-color': '#9D5D00',
    'danger-color': '#C42B1C',
  },
  dark: {
    'success-color': '#6CCB5F',
    'warning-color': '#FCE100',
    'danger-color': '#FF99A4',
  },
}
