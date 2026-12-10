import { describe, expect, it } from 'vitest'
import {
  ONLINE_TEXT_FILENAME,
  detectPreviewKind,
  detectPreviewKindForFile,
  isOnlineTextUrl,
  onlineTextUrl,
} from './mime'

describe('onlineTextUrl', () => {
  it('builds the viewpluginassignsubmission URL on a root install', () => {
    const href = onlineTextUrl('https://host.example/mod/assign/view.php?id=5&action=grader&userid=3#x', '5', '123')
    const url = new URL(href)
    expect(url.origin).toBe('https://host.example')
    expect(url.pathname).toBe('/mod/assign/view.php')
    expect(url.hash).toBe('')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      id: '5',
      sid: '123',
      plugin: 'onlinetext',
      action: 'viewpluginassignsubmission',
    })
  })

  it('keeps a Moodle sub-path install', () => {
    const href = onlineTextUrl('https://host.example/moodle/mod/assign/view.php?id=5&action=grading', '5', '9')
    expect(new URL(href).pathname).toBe('/moodle/mod/assign/view.php')
    expect(isOnlineTextUrl(href)).toBe(true)
  })
})

describe('isOnlineTextUrl', () => {
  const base = 'https://host.example/moodle/mod/assign/view.php'

  it('accepts the full online text view URL', () => {
    expect(isOnlineTextUrl(`${base}?id=5&sid=9&plugin=onlinetext&action=viewpluginassignsubmission`)).toBe(true)
  })

  it('rejects other actions, plugins, missing/non-numeric sid, and other scripts', () => {
    expect(isOnlineTextUrl(`${base}?id=5&action=grading`)).toBe(false)
    expect(isOnlineTextUrl(`${base}?id=5&sid=9&plugin=file&action=viewpluginassignsubmission`)).toBe(false)
    expect(isOnlineTextUrl(`${base}?id=5&plugin=onlinetext&action=viewpluginassignsubmission`)).toBe(false)
    expect(isOnlineTextUrl(`${base}?id=5&sid=abc&plugin=onlinetext&action=viewpluginassignsubmission`)).toBe(false)
    expect(
      isOnlineTextUrl('https://host.example/mod/assign/grader.php?id=5&sid=9&plugin=onlinetext&action=viewpluginassignsubmission'),
    ).toBe(false)
    expect(isOnlineTextUrl('not a url')).toBe(false)
  })
})

describe('detectPreviewKindForFile', () => {
  it('returns onlinetext by URL regardless of filename', () => {
    const url = onlineTextUrl('https://host.example/mod/assign/view.php?id=5', '5', '1')
    expect(detectPreviewKindForFile({ url, filename: ONLINE_TEXT_FILENAME })).toBe('onlinetext')
    expect(detectPreviewKindForFile({ url, filename: 'x.pdf' })).toBe('onlinetext')
  })

  it('falls back to filename detection for regular files', () => {
    const url = 'https://host.example/pluginfile.php/1/assignsubmission_file/submission_files/2/a.pdf'
    expect(detectPreviewKindForFile({ url, filename: 'a.pdf' })).toBe('pdf')
    expect(detectPreviewKindForFile({ url, filename: 'a.pdf' })).toBe(detectPreviewKind('a.pdf'))
  })

  it('uses the "Online text" label', () => {
    expect(ONLINE_TEXT_FILENAME).toBe('Online text')
  })
})
