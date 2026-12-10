import {
  MAX_CONFIG_BYTES,
  buildConfigExport,
  configExportFilename,
  describeParsedConfig,
  parseConfigImport,
  type ParsedConfig,
} from '../lib/configFile'
import { createPresetId, normalizePresets } from '../lib/gradePresets'
import {
  createProfileId,
  ensureHostPermission,
  getHostConfig,
  normalizeMoodleOrigin,
  originPermissionPattern,
  saveHostProfiles,
} from '../lib/host'
import { loadGradingModeByCmid } from '../lib/pendingGrades'
import { applyTheme, getSettings, saveSettings } from '../lib/settings'
import {
  STORAGE_KEYS,
  type ExtensionMessage,
  type GradePreset,
  type HostConfig,
  type HostProfile,
  type PreviewKind,
  type ThemePreference,
  type UserSettings,
} from '../lib/types'

const profilesList = document.getElementById('profilesList') as HTMLElement
const profileForm = document.getElementById('profileForm') as HTMLFormElement
const profileName = document.getElementById('profileName') as HTMLInputElement
const input = document.getElementById('moodleOrigin') as HTMLInputElement
const status = document.getElementById('formStatus') as HTMLParagraphElement
const presetsList = document.getElementById('presetsList') as HTMLElement
const presetForm = document.getElementById('presetForm') as HTMLFormElement
const presetName = document.getElementById('presetName') as HTMLInputElement
const presetPercent = document.getElementById('presetPercent') as HTMLInputElement
const presetComment = document.getElementById('presetComment') as HTMLTextAreaElement
const savePresetBtn = document.getElementById('savePresetBtn') as HTMLButtonElement
const clearPresetBtn = document.getElementById('clearPresetBtn') as HTMLButtonElement
const presetStatus = document.getElementById('presetStatus') as HTMLParagraphElement
const autoPreview = document.getElementById('autoPreview') as HTMLInputElement
const prefetch = document.getElementById('prefetch') as HTMLInputElement
const prefetchWindow = document.getElementById('prefetchWindow') as HTMLInputElement
const dualPane = document.getElementById('dualPane') as HTMLInputElement
const showFileMetadata = document.getElementById('showFileMetadata') as HTMLInputElement
const pdfMaxPages = document.getElementById('pdfMaxPages') as HTMLInputElement
const themeSelect = document.getElementById('themeSelect') as HTMLSelectElement
const assignCmid = document.getElementById('assignCmid') as HTMLInputElement
const preferredKind = document.getElementById('preferredKind') as HTMLSelectElement
const skipText = document.getElementById('skipText') as HTMLInputElement
const saveAssignPref = document.getElementById('saveAssignPref') as HTMLButtonElement
const graderNameInput = document.getElementById('graderName') as HTMLInputElement
const exportConfigBtn = document.getElementById('exportConfigBtn') as HTMLButtonElement
const importConfigBtn = document.getElementById('importConfigBtn') as HTMLButtonElement
const importConfigFile = document.getElementById('importConfigFile') as HTMLInputElement
const grantImportedRow = document.getElementById('grantImportedRow') as HTMLElement
const grantImportedBtn = document.getElementById('grantImportedBtn') as HTMLButtonElement
const configStatus = document.getElementById('configStatus') as HTMLParagraphElement

let profiles: HostProfile[] = []
let activeProfileId = ''
let presets: GradePreset[] = []
let editingPresetId = ''

async function boot(): Promise<void> {
  const [config, settings] = await Promise.all([getHostConfig(), getSettings()])
  applyTheme(settings.theme)
  renderSettings(settings)
  renderHostConfig(config)
  void refreshMissingPermissions()

  graderNameInput.addEventListener('change', () => {
    void saveSettings({ graderName: graderNameInput.value }).then((next) => {
      graderNameInput.value = next.graderName
    })
  })

  exportConfigBtn.addEventListener('click', () => {
    void exportConfiguration()
  })

  importConfigBtn.addEventListener('click', () => {
    importConfigFile.value = ''
    importConfigFile.click()
  })

  importConfigFile.addEventListener('change', () => {
    const file = importConfigFile.files?.[0]
    if (file) void importConfiguration(file)
  })

  grantImportedBtn.addEventListener('click', () => {
    void grantImportedPermissions()
  })

  autoPreview.addEventListener('change', () => {
    void saveSettings({ autoPreview: autoPreview.checked }).then(() => {
      setStatus(
        autoPreview.checked
          ? 'Auto Preview enabled. Keep the side panel open while grading.'
          : 'Auto Preview disabled.',
        'ok',
      )
    })
  })

  prefetch.addEventListener('change', () => {
    void saveSettings({ prefetch: prefetch.checked })
  })

  prefetchWindow.addEventListener('change', () => {
    const value = Number(prefetchWindow.value)
    void saveSettings({ prefetchWindow: value }).then((next) => {
      prefetchWindow.value = String(next.prefetchWindow)
    })
  })

  dualPane.addEventListener('change', () => {
    void saveSettings({ dualPane: dualPane.checked })
  })

  showFileMetadata.addEventListener('change', () => {
    void saveSettings({ showFileMetadata: showFileMetadata.checked })
  })

  pdfMaxPages.addEventListener('change', () => {
    const value = Number(pdfMaxPages.value)
    void saveSettings({ pdfMaxPages: value }).then((next) => {
      pdfMaxPages.value = String(next.pdfMaxPages)
    })
  })

  themeSelect.addEventListener('change', () => {
    const theme = themeSelect.value as ThemePreference
    applyTheme(theme)
    void saveSettings({ theme })
  })

  saveAssignPref.addEventListener('click', () => {
    void saveAssignmentPreference()
  })

  assignCmid.addEventListener('change', () => {
    void loadAssignmentPreference()
  })
}

function renderSettings(settings: UserSettings): void {
  autoPreview.checked = settings.autoPreview
  prefetch.checked = settings.prefetch
  prefetchWindow.value = String(settings.prefetchWindow)
  dualPane.checked = settings.dualPane
  showFileMetadata.checked = settings.showFileMetadata
  pdfMaxPages.value = String(settings.pdfMaxPages)
  themeSelect.value = settings.theme
  graderNameInput.value = settings.graderName
  presets = settings.presets
  editingPresetId = ''
  presetForm.reset()
  renderPresets()
}

function renderHostConfig(config: HostConfig | null): void {
  profiles = config?.profiles ?? []
  activeProfileId = config?.activeProfileId ?? profiles[0]?.id ?? ''
  renderProfiles()
  const active = profiles.find((p) => p.id === activeProfileId)
  if (active) {
    input.value = active.moodleOrigin
    profileName.value = active.name
    setStatus(`Active: ${active.name} (${active.moodleOrigin})`, 'ok')
  }
}

async function exportConfiguration(): Promise<void> {
  try {
    const [settings, config, modes] = await Promise.all([
      getSettings(),
      getHostConfig(),
      loadGradingModeByCmid(),
    ])
    const now = new Date()
    const payload = buildConfigExport(settings, config, modes, now)
    const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = configExportFilename(now)
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
    setConfigStatus(`Exported ${describeParsedConfig({
      settings: payload.settings,
      hostConfig: config,
      gradingModeByCmid: payload.gradingModeByCmid,
    })}.`, 'ok')
  } catch (error) {
    setConfigStatus(error instanceof Error ? error.message : 'Export failed.', 'bad')
  }
}

async function importConfiguration(file: File): Promise<void> {
  if (file.size > MAX_CONFIG_BYTES) {
    setConfigStatus('This file is too large to be a configuration file.', 'bad')
    return
  }
  let parsed: ParsedConfig
  try {
    parsed = parseConfigImport(await file.text())
  } catch (error) {
    setConfigStatus(error instanceof Error ? error.message : 'Could not read that file.', 'bad')
    return
  }

  const summary = describeParsedConfig(parsed)
  const confirmed = window.confirm(
    `Load ${file.name}?\n\nIt contains ${summary}.\n\nThis replaces your current Moodle sites, name, presets, and preview options.`,
  )
  if (!confirmed) {
    setConfigStatus('Import cancelled.', '')
    return
  }

  try {
    const settings = await saveSettings(parsed.settings)
    let config = await getHostConfig()
    if (parsed.hostConfig?.profiles?.length) {
      config = await saveHostProfiles(
        parsed.hostConfig.profiles,
        parsed.hostConfig.activeProfileId ?? parsed.hostConfig.profiles[0]!.id,
      )
    }
    if (Object.keys(parsed.gradingModeByCmid).length > 0) {
      const modes = await loadGradingModeByCmid()
      await chrome.storage.local.set({
        [STORAGE_KEYS.gradingModeByCmid]: { ...modes, ...parsed.gradingModeByCmid },
      })
    }

    applyTheme(settings.theme)
    renderSettings(settings)
    renderHostConfig(config)
    const message: ExtensionMessage = { type: 'HOST_CONFIG_UPDATED' }
    void chrome.runtime.sendMessage(message).catch(() => undefined)

    const missing = await refreshMissingPermissions()
    setConfigStatus(
      missing.length > 0
        ? `Loaded ${summary}. Grant access to ${missing.length} Moodle site${missing.length === 1 ? '' : 's'} below, then reload grading tabs.`
        : `Loaded ${summary}. Reload any open grading tabs.`,
      'ok',
    )
  } catch (error) {
    setConfigStatus(error instanceof Error ? error.message : 'Import failed.', 'bad')
  }
}

/** Origins in the saved profiles that the extension cannot fetch from yet. */
async function refreshMissingPermissions(): Promise<string[]> {
  const missing: string[] = []
  for (const profile of profiles) {
    const has = await chrome.permissions.contains({
      origins: [originPermissionPattern(profile.moodleOrigin)],
    })
    if (!has) missing.push(profile.moodleOrigin)
  }
  grantImportedRow.hidden = missing.length === 0
  grantImportedBtn.textContent =
    missing.length === 1
      ? `Grant access to ${missing[0]}`
      : `Grant access to ${missing.length} Moodle sites`
  return missing
}

async function grantImportedPermissions(): Promise<void> {
  // permissions.request must run inside the click gesture, before any other await.
  const origins = profiles.map((p) => originPermissionPattern(p.moodleOrigin))
  try {
    const granted = await chrome.permissions.request({ origins })
    const missing = await refreshMissingPermissions()
    setConfigStatus(
      granted && missing.length === 0
        ? 'Access granted. Reload any open grading tabs.'
        : 'Some Moodle sites still need access. Previews will not load for them.',
      granted && missing.length === 0 ? 'ok' : 'bad',
    )
  } catch (error) {
    setConfigStatus(error instanceof Error ? error.message : 'Permission request failed.', 'bad')
  }
}

function setConfigStatus(text: string, kind: 'ok' | 'bad' | ''): void {
  configStatus.textContent = text
  configStatus.classList.remove('ok', 'bad')
  if (kind) configStatus.classList.add(kind)
}

profileForm.addEventListener('submit', (event) => {
  event.preventDefault()
  void saveProfile()
})

presetForm.addEventListener('submit', (event) => {
  event.preventDefault()
  void savePreset()
})

clearPresetBtn.addEventListener('click', () => {
  clearPresetForm()
  setPresetStatus('Preset form cleared.', '')
})

async function saveProfile(): Promise<void> {
  setStatus('Saving…', '')
  try {
    const origin = normalizeMoodleOrigin(input.value)
    const name = profileName.value.trim() || 'Moodle'
    const granted = await ensureHostPermission(origin)
    if (!granted) {
      setStatus('Permission was not granted. Preview cannot fetch Moodle files without access.', 'bad')
      return
    }

    const existing = profiles.find((p) => p.moodleOrigin === origin)
    if (existing) {
      existing.name = name
      activeProfileId = existing.id
    } else {
      const profile: HostProfile = {
        id: createProfileId(),
        name,
        moodleOrigin: origin,
      }
      profiles.push(profile)
      activeProfileId = profile.id
    }

    const config = await saveHostProfiles(profiles, activeProfileId)
    profiles = config.profiles ?? []
    activeProfileId = config.activeProfileId ?? activeProfileId
    renderProfiles()

    const message: ExtensionMessage = { type: 'HOST_CONFIG_UPDATED' }
    void chrome.runtime.sendMessage(message)

    setStatus(
      `Saved ${config.moodleOrigin}. Reload grading tabs, then use Preview or Auto Preview.`,
      'ok',
    )
  } catch (error) {
    const text = error instanceof Error ? error.message : 'Could not save settings'
    setStatus(text, 'bad')
  }
}

function renderPresets(): void {
  presetsList.replaceChildren()
  updatePresetFormUi()
  if (presets.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'msp-help'
    empty.textContent = 'No grade presets yet.'
    presetsList.appendChild(empty)
    return
  }

  for (const preset of presets) {
    const row = document.createElement('div')
    row.className = 'msp-profile-row is-selectable'
    if (preset.id === editingPresetId) row.classList.add('is-active')
    row.tabIndex = 0
    row.setAttribute('role', 'button')
    row.setAttribute('aria-pressed', preset.id === editingPresetId ? 'true' : 'false')
    row.addEventListener('click', (event) => {
      if (event.target instanceof HTMLElement && event.target.closest('button')) return
      togglePresetSelection(preset.id)
    })
    row.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      togglePresetSelection(preset.id)
    })

    const main = document.createElement('div')
    main.className = 'msp-profile-main'
    main.innerHTML =
      `<strong>${escapeHtml(preset.name)}</strong>` +
      `<div class="msp-help">${escapeHtml(formatPresetSummary(preset))}</div>` +
      `<div class="msp-help">${escapeHtml(formatPresetCommentPreview(preset.comment))}</div>`

    const actions = document.createElement('div')
    actions.className = 'msp-profile-actions'

    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = 'Remove'
    remove.addEventListener('click', (event) => {
      event.stopPropagation()
      void removePreset(preset.id)
    })

    actions.appendChild(remove)
    row.append(main, actions)
    presetsList.appendChild(row)
  }
}

function togglePresetSelection(presetId: string): void {
  if (editingPresetId === presetId) {
    clearPresetForm()
    return
  }

  const preset = presets.find((item) => item.id === presetId)
  if (!preset) return
  editingPresetId = preset.id
  presetName.value = preset.name
  presetPercent.value = String(preset.percent)
  presetComment.value = preset.comment
  renderPresets()
}

async function savePreset(): Promise<void> {
  const name = presetName.value.trim()
  const percent = Number(presetPercent.value)
  const comment = presetComment.value
  const wasEditing = Boolean(editingPresetId)

  if (!name) {
    setPresetStatus('Enter a preset name.', 'bad')
    presetName.focus()
    return
  }

  if (!Number.isFinite(percent)) {
    setPresetStatus('Enter a percent from 0 to 100.', 'bad')
    presetPercent.focus()
    return
  }

  const presetId = editingPresetId || createPresetId()
  const rawPresets = editingPresetId
    ? presets.map((preset) =>
        preset.id === editingPresetId
          ? {
              id: presetId,
              name,
              percent,
              comment,
            }
          : preset,
      )
    : [
        ...presets,
        {
          id: presetId,
          name,
          percent,
          comment,
        },
      ]

  const nextSettings = await saveSettings({ presets: normalizePresets(rawPresets) })
  presets = nextSettings.presets
  const savedPreset = presets.find((preset) => preset.id === presetId)
  editingPresetId = savedPreset?.id ?? ''
  if (savedPreset) {
    presetName.value = savedPreset.name
    presetPercent.value = String(savedPreset.percent)
    presetComment.value = savedPreset.comment
  }
  renderPresets()
  setPresetStatus(wasEditing ? 'Preset updated.' : 'Preset added.', 'ok')
}

async function removePreset(presetId: string): Promise<void> {
  const nextSettings = await saveSettings({
    presets: normalizePresets(presets.filter((preset) => preset.id !== presetId)),
  })
  presets = nextSettings.presets
  if (editingPresetId === presetId) {
    clearPresetForm()
  } else {
    renderPresets()
  }
  setPresetStatus('Preset removed.', 'ok')
}

function clearPresetForm(): void {
  editingPresetId = ''
  presetForm.reset()
  renderPresets()
}

function updatePresetFormUi(): void {
  savePresetBtn.textContent = editingPresetId ? 'Update preset' : 'Add preset'
}

function formatPresetSummary(preset: GradePreset): string {
  return `${preset.percent}% of max grade`
}

function formatPresetCommentPreview(comment: string): string {
  const condensed = comment.replace(/\s+/g, ' ').trim()
  return condensed ? condensed : 'No feedback comment'
}

function renderProfiles(): void {
  profilesList.replaceChildren()
  if (profiles.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'msp-help'
    empty.textContent = 'No profiles yet.'
    profilesList.appendChild(empty)
    return
  }

  for (const profile of profiles) {
    const row = document.createElement('div')
    row.className = 'msp-profile-row'
    if (profile.id === activeProfileId) row.classList.add('is-active')

    const label = document.createElement('div')
    label.innerHTML = `<strong>${escapeHtml(profile.name)}</strong><div class="msp-help">${escapeHtml(profile.moodleOrigin)}</div>`

    const actions = document.createElement('div')
    actions.className = 'msp-profile-actions'

    const activate = document.createElement('button')
    activate.type = 'button'
    activate.textContent = profile.id === activeProfileId ? 'Active' : 'Use'
    activate.disabled = profile.id === activeProfileId
    activate.addEventListener('click', () => {
      void (async () => {
        activeProfileId = profile.id
        const config = await saveHostProfiles(profiles, activeProfileId)
        profiles = config.profiles ?? []
        activeProfileId = config.activeProfileId ?? activeProfileId
        input.value = profile.moodleOrigin
        profileName.value = profile.name
        renderProfiles()
        const message: ExtensionMessage = { type: 'HOST_CONFIG_UPDATED' }
        void chrome.runtime.sendMessage(message)
        setStatus(`Active profile: ${profile.name}`, 'ok')
      })()
    })

    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = 'Remove'
    remove.addEventListener('click', () => {
      void (async () => {
        if (profiles.length <= 1) {
          setStatus('Keep at least one Moodle profile.', 'bad')
          return
        }
        profiles = profiles.filter((p) => p.id !== profile.id)
        if (activeProfileId === profile.id) {
          activeProfileId = profiles[0]!.id
        }
        const config = await saveHostProfiles(profiles, activeProfileId)
        profiles = config.profiles ?? []
        activeProfileId = config.activeProfileId ?? activeProfileId
        renderProfiles()
        setStatus('Profile removed.', 'ok')
      })()
    })

    actions.append(activate, remove)
    row.append(label, actions)
    profilesList.appendChild(row)
  }
}

async function loadAssignmentPreference(): Promise<void> {
  const cmid = assignCmid.value.trim()
  const settings = await getSettings()
  const pref = cmid ? settings.assignmentPrefs[cmid] : undefined
  preferredKind.value = pref?.preferredKind ?? ''
  skipText.checked = Boolean(pref?.skipText)
}

async function saveAssignmentPreference(): Promise<void> {
  const cmid = assignCmid.value.trim()
  if (!/^\d+$/.test(cmid)) {
    setStatus('Enter a numeric assignment cmid from the Moodle URL.', 'bad')
    return
  }
  const settings = await getSettings()
  const nextPrefs = { ...settings.assignmentPrefs }
  const kind = preferredKind.value as PreviewKind | ''
  if (!kind && !skipText.checked) {
    delete nextPrefs[cmid]
  } else {
    nextPrefs[cmid] = {
      preferredKind: kind || undefined,
      skipText: skipText.checked || undefined,
    }
  }
  await saveSettings({ assignmentPrefs: nextPrefs })
  setStatus(`Saved preference for assignment ${cmid}.`, 'ok')
}

function setStatus(text: string, kind: 'ok' | 'bad' | ''): void {
  status.textContent = text
  status.classList.remove('ok', 'bad')
  if (kind) status.classList.add(kind)
}

function setPresetStatus(text: string, kind: 'ok' | 'bad' | ''): void {
  presetStatus.textContent = text
  presetStatus.classList.remove('ok', 'bad')
  if (kind) presetStatus.classList.add(kind)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

void boot()
