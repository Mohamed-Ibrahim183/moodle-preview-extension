import { STORAGE_KEYS, type PendingGrade } from './types'

export function pendingGradeKey(origin: string, cmid: string, userid: string): string {
  return `${origin}::${cmid || 'none'}::${userid}`
}

export async function loadPendingGradesMap(): Promise<Record<string, PendingGrade>> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.pendingGrades)
  const map = result[STORAGE_KEYS.pendingGrades] as Record<string, PendingGrade> | undefined
  return map && typeof map === 'object' ? { ...map } : {}
}

export async function getPendingGrade(key: string): Promise<PendingGrade | undefined> {
  const map = await loadPendingGradesMap()
  return map[key]
}

export async function setPendingGrade(
  key: string,
  grade: string,
  comment: string,
): Promise<PendingGrade> {
  const map = await loadPendingGradesMap()
  const entry: PendingGrade = {
    grade: grade.trim(),
    comment,
    updatedAt: Date.now(),
  }
  map[key] = entry
  await chrome.storage.local.set({ [STORAGE_KEYS.pendingGrades]: map })
  return entry
}

export async function removePendingGrades(keys: string[]): Promise<void> {
  if (keys.length === 0) return
  const map = await loadPendingGradesMap()
  let changed = false
  for (const key of keys) {
    if (key in map) {
      delete map[key]
      changed = true
    }
  }
  if (changed) {
    await chrome.storage.local.set({ [STORAGE_KEYS.pendingGrades]: map })
  }
}

/** Pending entries for one assignment origin+cmid, keyed by userid. */
export function pendingForAssignment(
  map: Record<string, PendingGrade>,
  origin: string,
  cmid: string,
): Map<string, PendingGrade> {
  const prefix = `${origin}::${cmid || 'none'}::`
  const out = new Map<string, PendingGrade>()
  for (const [key, value] of Object.entries(map)) {
    if (!key.startsWith(prefix)) continue
    const userid = key.slice(prefix.length)
    if (userid) out.set(userid, value)
  }
  return out
}

export async function loadGradingModeByCmid(): Promise<Record<string, string>> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.gradingModeByCmid)
  const map = result[STORAGE_KEYS.gradingModeByCmid] as Record<string, string> | undefined
  return map && typeof map === 'object' ? { ...map } : {}
}

export async function getGradingModeForCmid(
  cmid: string | undefined,
): Promise<'oneByOne' | 'bulkLocal'> {
  if (!cmid) return 'bulkLocal'
  const map = await loadGradingModeByCmid()
  return map[cmid] === 'oneByOne' ? 'oneByOne' : 'bulkLocal'
}

export async function setGradingModeForCmid(
  cmid: string | undefined,
  mode: 'oneByOne' | 'bulkLocal',
): Promise<void> {
  if (!cmid) return
  const map = await loadGradingModeByCmid()
  map[cmid] = mode
  await chrome.storage.local.set({ [STORAGE_KEYS.gradingModeByCmid]: map })
}
