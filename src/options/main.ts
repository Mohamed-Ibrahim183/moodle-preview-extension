import {
  createProfileId,
  ensureHostPermission,
  getHostConfig,
  normalizeMoodleOrigin,
  saveHostProfiles,
} from '../lib/host'
import { applyTheme, getSettings, saveSettings } from '../lib/settings'
import type {
  ExtensionMessage,
  HostProfile,
  PreviewKind,
  ThemePreference,
} from '../lib/types'

const profilesList = document.getElementById('profilesList') as HTMLElement
const profileForm = document.getElementById('profileForm') as HTMLFormElement
const profileName = document.getElementById('profileName') as HTMLInputElement
const input = document.getElementById('moodleOrigin') as HTMLInputElement
const status = document.getElementById('formStatus') as HTMLParagraphElement
const autoPreview = document.getElementById('autoPreview') as HTMLInputElement
const prefetch = document.getElementById('prefetch') as HTMLInputElement
const prefetchWindow = document.getElementById('prefetchWindow') as HTMLInputElement
const dualPane = document.getElementById('dualPane') as HTMLInputElement
const pdfMaxPages = document.getElementById('pdfMaxPages') as HTMLInputElement
const themeSelect = document.getElementById('themeSelect') as HTMLSelectElement
const assignCmid = document.getElementById('assignCmid') as HTMLInputElement
const preferredKind = document.getElementById('preferredKind') as HTMLSelectElement
const skipText = document.getElementById('skipText') as HTMLInputElement
const saveAssignPref = document.getElementById('saveAssignPref') as HTMLButtonElement

let profiles: HostProfile[] = []
let activeProfileId = ''

async function boot(): Promise<void> {
  const [config, settings] = await Promise.all([getHostConfig(), getSettings()])
  applyTheme(settings.theme)
  autoPreview.checked = settings.autoPreview
  prefetch.checked = settings.prefetch
  prefetchWindow.value = String(settings.prefetchWindow)
  dualPane.checked = settings.dualPane
  pdfMaxPages.value = String(settings.pdfMaxPages)
  themeSelect.value = settings.theme

  if (config) {
    profiles = config.profiles ?? []
    activeProfileId = config.activeProfileId ?? profiles[0]?.id ?? ''
    renderProfiles()
    const active = profiles.find((p) => p.id === activeProfileId)
    if (active) {
      input.value = active.moodleOrigin
      profileName.value = active.name
      setStatus(`Active: ${active.name} (${active.moodleOrigin})`, 'ok')
    }
  }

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

profileForm.addEventListener('submit', (event) => {
  event.preventDefault()
  void saveProfile()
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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

void boot()
