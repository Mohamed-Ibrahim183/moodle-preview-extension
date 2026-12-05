import { describe, expect, it } from 'vitest'
import { createAutoPreviewState, decideAutoPreview } from './autoPreview'

describe('decideAutoPreview', () => {
  it('previews the first student submission', () => {
    const state = createAutoPreviewState()
    const result = decideAutoPreview(state, 'user:1', 'https://moodle/file1.pdf')
    expect(result.preview).toBe(true)
    expect(result.state.lastPreviewedUrl).toBe('https://moodle/file1.pdf')
  })

  it('does not re-preview the same student file', () => {
    let state = createAutoPreviewState()
    state = decideAutoPreview(state, 'user:1', 'https://moodle/file1.pdf').state
    const result = decideAutoPreview(state, 'user:1', 'https://moodle/file1.pdf')
    expect(result.preview).toBe(false)
  })

  it('skips stale previous-student links while userid already changed', () => {
    let state = createAutoPreviewState()
    state = decideAutoPreview(state, 'user:1', 'https://moodle/file1.pdf').state

    // URL/userid moved to student 2, DOM still shows student 1 file.
    const stale = decideAutoPreview(state, 'user:2', 'https://moodle/file1.pdf')
    expect(stale.preview).toBe(false)

    // Further DOM churn before links swap must not re-request student 1.
    const staleAgain = decideAutoPreview(
      stale.state,
      'user:2',
      'https://moodle/file1.pdf',
    )
    expect(staleAgain.preview).toBe(false)

    // DOM catches up with student 2 file.
    const next = decideAutoPreview(staleAgain.state, 'user:2', 'https://moodle/file2.pdf')
    expect(next.preview).toBe(true)
    expect(next.state.lastPreviewedUrl).toBe('https://moodle/file2.pdf')
  })

  it('does not re-preview after userid catch-up when file was already shown', () => {
    let state = createAutoPreviewState()
    state = decideAutoPreview(state, 'user:1', 'https://moodle/file1.pdf').state
    state = decideAutoPreview(state, 'user:1', 'https://moodle/file2.pdf').state

    const catchUp = decideAutoPreview(state, 'user:2', 'https://moodle/file2.pdf')
    expect(catchUp.preview).toBe(false)

    const catchUpAgain = decideAutoPreview(
      catchUp.state,
      'user:2',
      'https://moodle/file2.pdf',
    )
    expect(catchUpAgain.preview).toBe(false)
  })

  it('previews immediately when student and file url change together', () => {
    let state = createAutoPreviewState()
    state = decideAutoPreview(state, 'user:1', 'https://moodle/file1.pdf').state

    const result = decideAutoPreview(state, 'user:2', 'https://moodle/file2.pdf')
    expect(result.preview).toBe(true)
    expect(result.state.lastPreviewedUrl).toBe('https://moodle/file2.pdf')
  })

  it('does not re-download when DOM updates before userid and userid catches up later', () => {
    let state = createAutoPreviewState()
    state = decideAutoPreview(state, 'user:1', 'https://moodle/file1.pdf').state

    // Links already show student 2 while URL still says student 1.
    const early = decideAutoPreview(state, 'user:1', 'https://moodle/file2.pdf')
    expect(early.preview).toBe(true)

    // userid finally updates; same file must not download again.
    const later = decideAutoPreview(early.state, 'user:2', 'https://moodle/file2.pdf')
    expect(later.preview).toBe(false)
  })
})
