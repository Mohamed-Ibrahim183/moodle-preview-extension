import { describe, expect, it } from 'vitest'
import { isSubmissionFileHref } from './linkDetect'

describe('isSubmissionFileHref', () => {
  it('accepts same-origin pluginfile links', () => {
    const href = `${location.origin}/pluginfile.php/123/mod_assign/submission_files/1/report.pdf`
    expect(isSubmissionFileHref(href)).toBe(true)
  })

  it('rejects other origins and non-file links', () => {
    expect(isSubmissionFileHref('https://other.example/pluginfile.php/1/a.pdf')).toBe(false)
    expect(isSubmissionFileHref(`${location.origin}/course/view.php?id=1`)).toBe(false)
    expect(isSubmissionFileHref('javascript:void(0)')).toBe(false)
  })

  it('does not treat assign view pages as file links', () => {
    expect(isSubmissionFileHref(`${location.origin}/mod/assign/view.php?id=12`)).toBe(false)
  })
})
