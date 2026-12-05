import {
  ensureHostPermission,
  getHostConfig,
  normalizeMoodleOrigin,
  saveHostConfig,
} from '../lib/host'
import { applyTheme, getSettings, saveSettings } from '../lib/settings'
import type { ExtensionMessage, ThemePreference } from '../lib/types'

const form = document.getElementById('hostForm') as HTMLFormElement
const input = document.getElementById('moodleOrigin') as HTMLInputElement
const status = document.getElementById('formStatus') as HTMLParagraphElement
const autoPreview = document.getElementById('autoPreview') as HTMLInputElement
const themeSelect = document.getElementById('themeSelect') as HTMLSelectElement

async function boot(): Promise<void> {
  const [config, settings] = await Promise.all([getHostConfig(), getSettings()])
  applyTheme(settings.theme)
  autoPreview.checked = settings.autoPreview
  themeSelect.value = settings.theme

  if (config?.moodleOrigin) {
    input.value = config.moodleOrigin
    setStatus(`Configured for ${config.moodleOrigin}`, 'ok')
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

  themeSelect.addEventListener('change', () => {
    const theme = themeSelect.value as ThemePreference
    applyTheme(theme)
    void saveSettings({ theme })
  })
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  void save()
})

async function save(): Promise<void> {
  setStatus('Saving…', '')
  try {
    const origin = normalizeMoodleOrigin(input.value)
    const granted = await ensureHostPermission(origin)
    if (!granted) {
      setStatus('Permission was not granted. Preview cannot fetch Moodle files without access.', 'bad')
      return
    }

    const config = await saveHostConfig(origin)
    input.value = config.moodleOrigin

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

function setStatus(text: string, kind: 'ok' | 'bad' | ''): void {
  status.textContent = text
  status.classList.remove('ok', 'bad')
  if (kind) status.classList.add(kind)
}

void boot()
