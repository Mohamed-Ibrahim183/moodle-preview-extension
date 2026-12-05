import type { HostConfig } from './types'
import { STORAGE_KEYS } from './types'

export function normalizeMoodleOrigin(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) {
    throw new Error('Moodle URL is required')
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

export async function getHostConfig(): Promise<HostConfig | null> {
  const result = await chrome.storage.sync.get(STORAGE_KEYS.hostConfig)
  const config = result[STORAGE_KEYS.hostConfig] as HostConfig | undefined
  if (!config?.moodleOrigin) return null
  return config
}

export async function saveHostConfig(moodleOrigin: string): Promise<HostConfig> {
  const config: HostConfig = { moodleOrigin: normalizeMoodleOrigin(moodleOrigin) }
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
