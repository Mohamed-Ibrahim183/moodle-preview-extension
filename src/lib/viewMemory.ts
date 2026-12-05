import { STORAGE_KEYS, type ViewMemoryEntry } from './types'

type ViewMemoryMap = Record<string, ViewMemoryEntry>

export async function getViewMemory(url: string): Promise<ViewMemoryEntry | undefined> {
  const result = await chrome.storage.session.get(STORAGE_KEYS.viewMemory)
  const map = result[STORAGE_KEYS.viewMemory] as ViewMemoryMap | undefined
  return map?.[url]
}

export async function setViewMemory(url: string, patch: ViewMemoryEntry): Promise<void> {
  const result = await chrome.storage.session.get(STORAGE_KEYS.viewMemory)
  const map: ViewMemoryMap = { ...(result[STORAGE_KEYS.viewMemory] as ViewMemoryMap | undefined) }
  map[url] = { ...map[url], ...patch }
  const keys = Object.keys(map)
  if (keys.length > 40) {
    for (const key of keys.slice(0, keys.length - 40)) {
      delete map[key]
    }
  }
  await chrome.storage.session.set({ [STORAGE_KEYS.viewMemory]: map })
}
