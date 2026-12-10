import { describe, expect, it } from 'vitest'
import {
  CONFIG_FORMAT,
  CONFIG_VERSION,
  buildConfigExport,
  configExportFilename,
  describeParsedConfig,
  parseConfigImport,
} from './configFile'
import { fillPresetComment } from './gradePresets'
import { DEFAULT_SETTINGS, MAX_GRADER_NAME_LENGTH, normalizeSettings } from './settings'
import type { HostConfig, UserSettings } from './types'

const settings: UserSettings = normalizeSettings({
  autoPreview: true,
  theme: 'dark',
  graderName: '  Dr. Smith  ',
  presets: [
    { id: 'ai', name: 'AI Generated', percent: 0, comment: 'Looks AI generated — {name}' },
    { id: 'full', name: 'Full', percent: 100, comment: 'Great' },
  ],
})

const hostConfig: HostConfig = {
  moodleOrigin: 'https://b.example',
  profiles: [
    { id: 'p1', name: 'Uni A', moodleOrigin: 'https://a.example' },
    { id: 'p2', name: 'Uni B', moodleOrigin: 'https://b.example' },
  ],
  activeProfileId: 'p2',
}

describe('config export/import', () => {
  it('round-trips settings, presets, profiles, active profile and grading modes', () => {
    const exported = buildConfigExport(
      settings,
      hostConfig,
      { '12': 'oneByOne', '34': 'bulkLocal' },
      new Date('2026-12-10T10:00:00Z'),
    )
    expect(exported.format).toBe(CONFIG_FORMAT)
    expect(exported.version).toBe(CONFIG_VERSION)
    expect(exported.exportedAt).toBe('2026-12-10T10:00:00.000Z')

    const parsed = parseConfigImport(JSON.stringify(exported))
    expect(parsed.settings).toEqual(settings)
    expect(parsed.settings.graderName).toBe('Dr. Smith')
    expect(parsed.settings.presets.map((p) => p.name)).toEqual(['AI Generated', 'Full'])
    expect(parsed.hostConfig).toEqual(hostConfig)
    expect(parsed.hostConfig?.activeProfileId).toBe('p2')
    expect(parsed.gradingModeByCmid).toEqual({ '12': 'oneByOne', '34': 'bulkLocal' })
  })

  it('exports no student data keys', () => {
    const exported = buildConfigExport(settings, hostConfig, {})
    expect(Object.keys(exported).sort()).toEqual(
      ['exportedAt', 'format', 'gradingModeByCmid', 'moodle', 'settings', 'version'].sort(),
    )
  })

  it('rejects invalid JSON', () => {
    expect(() => parseConfigImport('{not json')).toThrow(/valid JSON/i)
  })

  it('rejects wrong format and non-objects', () => {
    expect(() => parseConfigImport(JSON.stringify({ format: 'other', version: 1 }))).toThrow(/not a Moodle/i)
    expect(() => parseConfigImport('[]')).toThrow(/not a Moodle/i)
    expect(() => parseConfigImport('null')).toThrow(/not a Moodle/i)
  })

  it('rejects a newer version', () => {
    expect(() =>
      parseConfigImport(JSON.stringify({ format: CONFIG_FORMAT, version: CONFIG_VERSION + 1 })),
    ).toThrow(/newer version/i)
  })

  it('rejects an invalid profile URL (ftp://x)', () => {
    const text = JSON.stringify({
      format: CONFIG_FORMAT,
      version: 1,
      settings: {},
      moodle: { profiles: [{ id: 'p', name: 'Bad', moodleOrigin: 'ftp://x' }] },
    })
    expect(() => parseConfigImport(text)).toThrow(/invalid Moodle site URL/i)
  })

  it('rejects an unparsable profile URL', () => {
    const text = JSON.stringify({
      format: CONFIG_FORMAT,
      version: 1,
      moodle: { profiles: [{ id: 'p', name: 'Bad', moodleOrigin: 'http://exa mple' }] },
    })
    expect(() => parseConfigImport(text)).toThrow(/invalid Moodle site URL/i)
  })

  it('ignores bad gradingModeByCmid entries', () => {
    const parsed = parseConfigImport(
      JSON.stringify({
        format: CONFIG_FORMAT,
        version: 1,
        gradingModeByCmid: { '5': 'bulkLocal', abc: 'oneByOne', '7': 'turbo', '8': 1 },
      }),
    )
    expect(parsed.gradingModeByCmid).toEqual({ '5': 'bulkLocal' })
  })

  it('returns hostConfig null when the moodle block is missing, and default settings', () => {
    const parsed = parseConfigImport(JSON.stringify({ format: CONFIG_FORMAT, version: 1 }))
    expect(parsed.hostConfig).toBeNull()
    expect(parsed.settings).toEqual(normalizeSettings(DEFAULT_SETTINGS))
    expect(parsed.gradingModeByCmid).toEqual({})
  })

  it('describes the parsed config', () => {
    const parsed = parseConfigImport(JSON.stringify(buildConfigExport(settings, hostConfig, {})))
    expect(describeParsedConfig(parsed)).toBe('2 Moodle sites, 2 grade presets, name "Dr. Smith"')
    const empty = parseConfigImport(JSON.stringify({ format: CONFIG_FORMAT, version: 1 }))
    expect(describeParsedConfig(empty)).toBe('0 Moodle sites, 0 grade presets')
  })

  it('names the export file with a local date stamp', () => {
    expect(configExportFilename(new Date(2026, 0, 5, 9, 30))).toBe(
      'moodle-submission-preview-config-2026-01-05.json',
    )
  })
})

describe('normalizeSettings graderName', () => {
  it('defaults to empty, trims, and caps length', () => {
    expect(normalizeSettings({}).graderName).toBe('')
    expect(normalizeSettings({ graderName: 42 as unknown as string }).graderName).toBe('')
    expect(normalizeSettings({ graderName: '  Ann  ' }).graderName).toBe('Ann')
    expect(normalizeSettings({ graderName: 'x'.repeat(500) }).graderName).toHaveLength(
      MAX_GRADER_NAME_LENGTH,
    )
    expect(MAX_GRADER_NAME_LENGTH).toBe(120)
  })
})

describe('fillPresetComment', () => {
  it('replaces {name} case-insensitively, all occurrences', () => {
    expect(fillPresetComment('Hi from {name}. -{NAME} / {Name}', ' Ann ')).toBe(
      'Hi from Ann. -Ann / Ann',
    )
  })

  it('leaves the comment unchanged when the name is blank', () => {
    expect(fillPresetComment('Signed {name}', '')).toBe('Signed {name}')
    expect(fillPresetComment('Signed {name}', '   ')).toBe('Signed {name}')
  })

  it('treats $ in the name literally', () => {
    expect(fillPresetComment('By {name}', 'A$&B')).toBe('By A$&B')
  })
})
