import {
  DEFAULT_PDF_MAX_PAGES,
  DEFAULT_PREFETCH_WINDOW,
  MAX_PDF_MAX_PAGES,
  MAX_PREFETCH_WINDOW,
  STORAGE_KEYS,
  type AssignmentPref,
  type PreviewKind,
  type UserSettings,
} from './types'
import { normalizePresets } from './gradePresets'

export const MAX_GRADER_NAME_LENGTH = 120

export const DEFAULT_SETTINGS: UserSettings = {
  autoPreview: false,
  theme: 'system',
  prefetch: true,
  prefetchWindow: DEFAULT_PREFETCH_WINDOW,
  pdfMaxPages: DEFAULT_PDF_MAX_PAGES,
  dualPane: false,
  showFileMetadata: false,
  graderName: '',
  presets: [],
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

  let prefetchWindow = Number(stored?.prefetchWindow ?? DEFAULT_PREFETCH_WINDOW)
  if (!Number.isFinite(prefetchWindow)) prefetchWindow = DEFAULT_PREFETCH_WINDOW
  prefetchWindow = Math.min(
    MAX_PREFETCH_WINDOW,
    Math.max(1, Math.floor(prefetchWindow)),
  )

  return {
    autoPreview: Boolean(stored?.autoPreview ?? DEFAULT_SETTINGS.autoPreview),
    theme: stored?.theme === 'light' || stored?.theme === 'dark' || stored?.theme === 'system'
      ? stored.theme
      : DEFAULT_SETTINGS.theme,
    prefetch: typeof stored?.prefetch === 'boolean' ? stored.prefetch : DEFAULT_SETTINGS.prefetch,
    prefetchWindow,
    pdfMaxPages,
    dualPane: typeof stored?.dualPane === 'boolean' ? stored.dualPane : DEFAULT_SETTINGS.dualPane,
    showFileMetadata:
      typeof stored?.showFileMetadata === 'boolean'
        ? stored.showFileMetadata
        : DEFAULT_SETTINGS.showFileMetadata,
    graderName:
      typeof stored?.graderName === 'string'
        ? stored.graderName.trim().slice(0, MAX_GRADER_NAME_LENGTH)
        : DEFAULT_SETTINGS.graderName,
    presets: normalizePresets(stored?.presets),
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
