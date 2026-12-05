import {
  DEFAULT_PDF_MAX_PAGES,
  MAX_PDF_MAX_PAGES,
  STORAGE_KEYS,
  type AssignmentPref,
  type PreviewKind,
  type UserSettings,
} from './types'

export const DEFAULT_SETTINGS: UserSettings = {
  autoPreview: false,
  theme: 'system',
  prefetch: true,
  pdfMaxPages: DEFAULT_PDF_MAX_PAGES,
  dualPane: false,
  assignmentPrefs: {},
}

export async function getSettings(): Promise<UserSettings> {
  const result = await chrome.storage.sync.get(STORAGE_KEYS.settings)
  const stored = result[STORAGE_KEYS.settings] as Partial<UserSettings> | undefined
  return normalizeSettings(stored)
}

export async function saveSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  const current = await getSettings()
  const next = normalizeSettings({ ...current, ...patch })
  await chrome.storage.sync.set({ [STORAGE_KEYS.settings]: next })
  return next
}

export function normalizeSettings(stored?: Partial<UserSettings> | null): UserSettings {
  const prefs = stored?.assignmentPrefs
  const assignmentPrefs: Record<string, AssignmentPref> =
    prefs && typeof prefs === 'object' ? { ...prefs } : {}

  let pdfMaxPages = Number(stored?.pdfMaxPages ?? DEFAULT_PDF_MAX_PAGES)
  if (!Number.isFinite(pdfMaxPages)) pdfMaxPages = DEFAULT_PDF_MAX_PAGES
  pdfMaxPages = Math.min(MAX_PDF_MAX_PAGES, Math.max(1, Math.floor(pdfMaxPages)))

  return {
    autoPreview: Boolean(stored?.autoPreview ?? DEFAULT_SETTINGS.autoPreview),
    theme: stored?.theme === 'light' || stored?.theme === 'dark' || stored?.theme === 'system'
      ? stored.theme
      : DEFAULT_SETTINGS.theme,
    prefetch: typeof stored?.prefetch === 'boolean' ? stored.prefetch : DEFAULT_SETTINGS.prefetch,
    pdfMaxPages,
    dualPane: typeof stored?.dualPane === 'boolean' ? stored.dualPane : DEFAULT_SETTINGS.dualPane,
    assignmentPrefs,
  }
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

export function getAssignmentPref(
  settings: UserSettings,
  cmid: string | undefined,
): AssignmentPref | undefined {
  if (!cmid) return undefined
  return settings.assignmentPrefs[cmid]
}

export async function rememberPreferredKind(
  cmid: string | undefined,
  kind: PreviewKind,
): Promise<void> {
  if (!cmid || kind === 'unsupported') return
  const settings = await getSettings()
  const prev = settings.assignmentPrefs[cmid] ?? {}
  await saveSettings({
    assignmentPrefs: {
      ...settings.assignmentPrefs,
      [cmid]: { ...prev, preferredKind: kind },
    },
  })
}
