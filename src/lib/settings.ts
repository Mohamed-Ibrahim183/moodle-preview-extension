import { STORAGE_KEYS, type UserSettings } from './types'

export const DEFAULT_SETTINGS: UserSettings = {
  autoPreview: false,
  theme: 'system',
}

export async function getSettings(): Promise<UserSettings> {
  const result = await chrome.storage.sync.get(STORAGE_KEYS.settings)
  const stored = result[STORAGE_KEYS.settings] as Partial<UserSettings> | undefined
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
  }
}

export async function saveSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  const current = await getSettings()
  const next: UserSettings = { ...current, ...patch }
  await chrome.storage.sync.set({ [STORAGE_KEYS.settings]: next })
  return next
}

export function resolveTheme(theme: UserSettings['theme']): 'light' | 'dark' {
  if (theme === 'light' || theme === 'dark') return theme
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme: UserSettings['theme']): void {
  const resolved = resolveTheme(theme)
  document.documentElement.dataset.theme = resolved
  document.documentElement.style.colorScheme = resolved
}
