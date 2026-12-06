import { describe, expect, it } from 'vitest'
import { normalizeSettings } from './settings'

describe('normalizeSettings', () => {
  it('fills defaults for partial stored settings', () => {
    const settings = normalizeSettings({ autoPreview: true })
    expect(settings.autoPreview).toBe(true)
    expect(settings.prefetch).toBe(true)
    expect(settings.prefetchWindow).toBe(5)
    expect(settings.dualPane).toBe(false)
    expect(settings.pdfMaxPages).toBe(40)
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
})
