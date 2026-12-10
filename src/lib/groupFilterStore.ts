import { STORAGE_KEYS } from './types'

export function groupFilterKey(origin: string, cmid: string): string {
  return `${origin}::${cmid}`
}

function cleanGroupIds(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  return [...new Set(list.filter((id): id is string => typeof id === 'string' && /^\d+$/.test(id)))]
}

export async function getSelectedGroupIds(origin: string, cmid: string): Promise<string[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.groupFilterByCmid)
  const map = result[STORAGE_KEYS.groupFilterByCmid] as Record<string, unknown> | undefined
  return cleanGroupIds(map?.[groupFilterKey(origin, cmid)])
}

export async function setSelectedGroupIds(
  origin: string,
  cmid: string,
  groupIds: readonly string[],
): Promise<void> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.groupFilterByCmid)
  const map = {
    ...((result[STORAGE_KEYS.groupFilterByCmid] as Record<string, string[]> | undefined) ?? {}),
  }
  const key = groupFilterKey(origin, cmid)
  const clean = cleanGroupIds(groupIds)
  if (clean.length === 0) delete map[key]
  else map[key] = clean
  await chrome.storage.local.set({ [STORAGE_KEYS.groupFilterByCmid]: map })
}
