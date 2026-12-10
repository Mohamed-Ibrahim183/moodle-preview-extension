import type { HostConfig, HostProfile } from './types'
import { STORAGE_KEYS } from './types'

export function normalizeMoodleOrigin(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) {
    throw new Error('Moodle URL is required')
  }
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    throw new Error('Moodle URL must be http or https')
  }
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  const url = new URL(withProtocol)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Moodle URL must be http or https')
  }
  return url.origin
}

export function originPermissionPattern(origin: string): string {
  return `${origin}/*`
}

export function createProfileId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function migrateHostConfig(raw: Partial<HostConfig> | undefined | null): HostConfig | null {
  if (!raw?.moodleOrigin && (!raw?.profiles || raw.profiles.length === 0)) return null

  const profiles: HostProfile[] = Array.isArray(raw.profiles)
    ? raw.profiles
        .filter((p) => p && typeof p.moodleOrigin === 'string' && p.moodleOrigin)
        .map((p) => ({
          id: typeof p.id === 'string' && p.id ? p.id : createProfileId(),
          name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Moodle',
          moodleOrigin: normalizeMoodleOrigin(p.moodleOrigin),
        }))
    : []

  let moodleOrigin = raw.moodleOrigin ? normalizeMoodleOrigin(raw.moodleOrigin) : ''
  let activeProfileId =
    typeof raw.activeProfileId === 'string' ? raw.activeProfileId : undefined

  if (profiles.length === 0 && moodleOrigin) {
    const id = createProfileId()
    profiles.push({ id, name: 'Default', moodleOrigin })
    activeProfileId = id
  }

  const active =
    profiles.find((p) => p.id === activeProfileId) ??
    profiles.find((p) => p.moodleOrigin === moodleOrigin) ??
    profiles[0]

  if (!active) return null

  return {
    moodleOrigin: active.moodleOrigin,
    profiles,
    activeProfileId: active.id,
  }
}

export async function getHostConfig(): Promise<HostConfig | null> {
  const result = await chrome.storage.sync.get(STORAGE_KEYS.hostConfig)
  return migrateHostConfig(result[STORAGE_KEYS.hostConfig] as HostConfig | undefined)
}

export async function getAllowedOrigins(): Promise<string[]> {
  const config = await getHostConfig()
  if (!config) return []
  const origins = new Set<string>()
  origins.add(config.moodleOrigin)
  for (const profile of config.profiles ?? []) {
    origins.add(profile.moodleOrigin)
  }
  return [...origins]
}

export async function saveHostConfig(moodleOrigin: string, name = 'Default'): Promise<HostConfig> {
  const origin = normalizeMoodleOrigin(moodleOrigin)
  const current = await getHostConfig()
  const profiles = [...(current?.profiles ?? [])]
  let active = profiles.find((p) => p.moodleOrigin === origin)
  if (!active) {
    active = { id: createProfileId(), name, moodleOrigin: origin }
    profiles.push(active)
  } else if (name && name !== 'Default') {
    active = { ...active, name }
    const idx = profiles.findIndex((p) => p.id === active!.id)
    if (idx >= 0) profiles[idx] = active
  }
  const config: HostConfig = {
    moodleOrigin: origin,
    profiles,
    activeProfileId: active.id,
  }
  await chrome.storage.sync.set({ [STORAGE_KEYS.hostConfig]: config })
  return config
}

export async function saveHostProfiles(
  profiles: HostProfile[],
  activeProfileId: string,
): Promise<HostConfig> {
  if (profiles.length === 0) {
    throw new Error('At least one Moodle profile is required')
  }
  const normalized = profiles.map((p) => ({
    id: p.id || createProfileId(),
    name: p.name.trim() || 'Moodle',
    moodleOrigin: normalizeMoodleOrigin(p.moodleOrigin),
  }))
  const active =
    normalized.find((p) => p.id === activeProfileId) ?? normalized[0]!
  const config: HostConfig = {
    moodleOrigin: active.moodleOrigin,
    profiles: normalized,
    activeProfileId: active.id,
  }
  await chrome.storage.sync.set({ [STORAGE_KEYS.hostConfig]: config })
  return config
}

export async function setActiveHostProfile(profileId: string): Promise<HostConfig> {
  const current = await getHostConfig()
  if (!current?.profiles?.length) {
    throw new Error('No Moodle profiles configured')
  }
  const active = current.profiles.find((p) => p.id === profileId)
  if (!active) throw new Error('Profile not found')
  const config: HostConfig = {
    moodleOrigin: active.moodleOrigin,
    profiles: current.profiles,
    activeProfileId: active.id,
  }
  await chrome.storage.sync.set({ [STORAGE_KEYS.hostConfig]: config })
  return config
}

export async function pageMatchesConfiguredHost(pageUrl: string): Promise<boolean> {
  const config = await getHostConfig()
  if (!config) return false
  try {
    return new URL(pageUrl).origin === config.moodleOrigin
  } catch {
    return false
  }
}

export async function ensureHostPermission(origin: string): Promise<boolean> {
  const origins = [originPermissionPattern(origin)]
  const already = await chrome.permissions.contains({ origins })
  if (already) return true
  return chrome.permissions.request({ origins })
}
