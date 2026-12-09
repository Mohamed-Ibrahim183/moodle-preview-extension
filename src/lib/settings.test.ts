import { describe, expect, it } from 'vitest'
import { normalizeSettings } from './settings'

describe('normalizeSettings', () => {
  it('fills defaults for partial stored settings', () => {
    const settings = normalizeSettings({ autoPreview: true })
    expect(settings.autoPreview).toBe(true)
    expect(settings.prefetch).toBe(true)
    expect(settings.prefetchWindow).toBe(5)
    expect(settings.dualPane).toBe(false)
    expect(settings.showFileMetadata).toBe(false)
    expect(settings.pdfMaxPages).toBe(40)
    expect(settings.presets).toEqual([])
    expect(settings.assignmentPrefs).toEqual({})
  })

  it('clamps pdfMaxPages', () => {
    expect(normalizeSettings({ pdfMaxPages: 999 }).pdfMaxPages).toBe(150)
    expect(normalizeSettings({ pdfMaxPages: 0 }).pdfMaxPages).toBe(1)
  })

  it('clamps prefetchWindow', () => {
    expect(normalizeSettings({ prefetchWindow: 99 }).prefetchWindow).toBe(20)
    expect(normalizeSettings({ prefetchWindow: 0 }).prefetchWindow).toBe(1)
  })

  it('normalizes presets', () => {
    const settings = normalizeSettings({
      presets: [
        {
          id: 'keep-me',
          name: '  Great work  ',
          percent: 105,
          // Runtime garbage from storage — normalizePresets must coerce to ''.
          comment: 123 as unknown as string,
        },
        { id: '', name: 'Needs work', percent: -5, comment: 'Retry' },
        { id: 'drop-me', name: '   ', percent: 50, comment: 'Ignored' },
      ],
    })

    expect(settings.presets).toHaveLength(2)
    expect(settings.presets[0]).toEqual({
      id: 'keep-me',
      name: 'Great work',
      percent: 100,
      comment: '',
    })
    expect(settings.presets[1]?.name).toBe('Needs work')
    expect(settings.presets[1]?.percent).toBe(0)
    expect(settings.presets[1]?.comment).toBe('Retry')
    expect(settings.presets[1]?.id).toMatch(/^preset_/)
  })
})
