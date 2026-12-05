import {
  ensureHostPermission,
  getHostConfig,
  normalizeMoodleOrigin,
  saveHostConfig,
} from '../lib/host'
import type { ExtensionMessage } from '../lib/types'

const form = document.getElementById('hostForm') as HTMLFormElement
const input = document.getElementById('moodleOrigin') as HTMLInputElement
const status = document.getElementById('formStatus') as HTMLParagraphElement

async function boot(): Promise<void> {
  const config = await getHostConfig()
  if (config?.moodleOrigin) {
    input.value = config.moodleOrigin
    setStatus(`Configured for ${config.moodleOrigin}`, 'ok')
  }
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
      `Saved ${config.moodleOrigin}. Open a grading page on that site and click Preview.`,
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
