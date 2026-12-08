// Shared UI edition coordinator.
// Keeps the Classic (Memphis) UI as the default and isolates Redesign (Fluent 2 /
// Material Design 3) theme preferences so switching between UIs never overwrites
// the other UI's saved palettes, auto-color state, or custom themes.

export const UI_EDITION_KEY = 'wta-ui-edition'
export const REDESIGN_THEME_STORAGE_KEY = 'theme-settings-redesign'

export function getUiEdition() {
  if (typeof localStorage === 'undefined') return 'classic'
  try {
    return localStorage.getItem(UI_EDITION_KEY) === 'redesign' ? 'redesign' : 'classic'
  } catch {
    return 'classic'
  }
}

export function switchUiStyle(target) {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return

  const currentEdition = getUiEdition()

  if (target === 'classic') {
    try {
      localStorage.setItem(UI_EDITION_KEY, 'classic')
    } catch {
      // Ignore storage failures and keep current session intact.
    }
    if (currentEdition !== 'classic') {
      window.location.reload()
    }
    return
  }

  if (target === 'fluent' || target === 'md3') {
    try {
      let saved = {}
      const raw = localStorage.getItem(REDESIGN_THEME_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') saved = parsed
      }
      saved.uiStyle = target
      localStorage.setItem(REDESIGN_THEME_STORAGE_KEY, JSON.stringify(saved))
      localStorage.setItem(UI_EDITION_KEY, 'redesign')
    } catch {
      // Ignore storage failures and continue reload attempt if edition changed.
    }
    if (currentEdition !== 'redesign') {
      window.location.reload()
    }
  }
}
