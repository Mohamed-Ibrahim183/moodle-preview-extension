import { STORAGE_KEYS } from './types'

export function noteStorageKey(origin: string, cmid: string, studentKey: string): string {
  return `${origin}::${cmid || 'none'}::${studentKey}`
}

export async function loadScratchNote(key: string): Promise<string> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.scratchNotes)
  const map = (result[STORAGE_KEYS.scratchNotes] as Record<string, string> | undefined) ?? {}
  return map[key] ?? ''
}

export async function saveScratchNote(key: string, text: string): Promise<void> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.scratchNotes)
  const map = { ...((result[STORAGE_KEYS.scratchNotes] as Record<string, string> | undefined) ?? {}) }
  if (!text.trim()) {
    delete map[key]
  } else {
    map[key] = text.slice(0, 8_000)
  }
  await chrome.storage.local.set({ [STORAGE_KEYS.scratchNotes]: map })
}
