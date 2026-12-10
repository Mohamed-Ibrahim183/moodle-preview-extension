import { migrateHostConfig } from './host'
import { normalizeSettings } from './settings'
import type { GradingMode, HostConfig, HostProfile, UserSettings } from './types'

export const CONFIG_FORMAT = 'moodle-submission-preview-config'
export const CONFIG_VERSION = 1
/** Config files are small JSON; anything larger is not ours. */
export const MAX_CONFIG_BYTES = 1024 * 1024

/**
 * Portable extension configuration. Deliberately excludes student data
 * (pending grades, feedback drafts, reviewed files, previews).
 */
export interface ConfigFile {
  format: typeof CONFIG_FORMAT
  version: number
  exportedAt: string
  settings: UserSettings
  moodle: {
    profiles: HostProfile[]
    activeProfileId?: string
  }
  gradingModeByCmid: Record<string, GradingMode>
}

export interface ParsedConfig {
  settings: UserSettings
  hostConfig: HostConfig | null
  gradingModeByCmid: Record<string, GradingMode>
}

export function buildConfigExport(
  settings: UserSettings,
  hostConfig: HostConfig | null,
  gradingModeByCmid: Record<string, string>,
  now: Date = new Date(),
): ConfigFile {
  return {
    format: CONFIG_FORMAT,
    version: CONFIG_VERSION,
    exportedAt: now.toISOString(),
    settings: normalizeSettings(settings),
    moodle: {
      profiles: (hostConfig?.profiles ?? []).map((p) => ({ ...p })),
      activeProfileId: hostConfig?.activeProfileId,
    },
    gradingModeByCmid: normalizeGradingModes(gradingModeByCmid),
  }
}

export function configExportFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  return `moodle-submission-preview-config-${stamp}.json`
}

function normalizeGradingModes(raw: unknown): Record<string, GradingMode> {
  const out: Record<string, GradingMode> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [cmid, mode] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(cmid)) continue
    if (mode === 'oneByOne' || mode === 'bulkLocal') out[cmid] = mode
  }
  return out
}

/** Validate and normalize an imported config file. Throws a user-facing Error. */
export function parseConfigImport(text: string): ParsedConfig {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('This file is not valid JSON.')
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('This file is not a Moodle Submission Preview config.')
  }
  const data = raw as Partial<Record<keyof ConfigFile, unknown>>
  if (data.format !== CONFIG_FORMAT) {
    throw new Error('This file is not a Moodle Submission Preview config.')
  }
  const version = Number(data.version)
  if (!Number.isFinite(version) || version > CONFIG_VERSION) {
    throw new Error('This config was made by a newer version of the extension. Update it first.')
  }

  const settingsRaw =
    data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)
      ? (data.settings as Partial<UserSettings>)
      : {}
  const settings = normalizeSettings(settingsRaw)

  let hostConfig: HostConfig | null = null
  const moodle = data.moodle as { profiles?: unknown; activeProfileId?: unknown } | undefined
  if (moodle && Array.isArray(moodle.profiles)) {
    const profiles = moodle.profiles.filter(
      (p): p is HostProfile =>
        Boolean(p) && typeof p === 'object' && typeof (p as HostProfile).moodleOrigin === 'string',
    )
    try {
      hostConfig = migrateHostConfig({
        moodleOrigin: '',
        profiles,
        activeProfileId:
          typeof moodle.activeProfileId === 'string' ? moodle.activeProfileId : undefined,
      })
    } catch {
      throw new Error('The config contains an invalid Moodle site URL.')
    }
  }

  return {
    settings,
    hostConfig,
    gradingModeByCmid: normalizeGradingModes(data.gradingModeByCmid),
  }
}

export function describeParsedConfig(parsed: ParsedConfig): string {
  const parts: string[] = []
  const sites = parsed.hostConfig?.profiles?.length ?? 0
  parts.push(`${sites} Moodle site${sites === 1 ? '' : 's'}`)
  const presets = parsed.settings.presets.length
  parts.push(`${presets} grade preset${presets === 1 ? '' : 's'}`)
  if (parsed.settings.graderName) parts.push(`name "${parsed.settings.graderName}"`)
  return parts.join(', ')
}
