import { describe, expect, it } from 'vitest'
import {
  createListPublishState,
  fingerprintSubmissionUrls,
  planSubmissionListPublish,
} from './submissionListPublish'

describe('fingerprintSubmissionUrls', () => {
  it('sorts URLs for a stable fingerprint', () => {
    expect(fingerprintSubmissionUrls(['b.pdf', 'a.pdf'])).toBe('a.pdf\nb.pdf')
    expect(fingerprintSubmissionUrls(['a.pdf', 'b.pdf'])).toBe('a.pdf\nb.pdf')
  })
})

describe('planSubmissionListPublish', () => {
  it('publishes the first student list', () => {
    const state = createListPublishState()
    const result = planSubmissionListPublish(state, 'user:1', ['https://moodle/a.pdf'])
    expect(result.action).toBe('publish')
    expect(result.state.lastStudentKey).toBe('user:1')
    expect(result.state.lastUrlFingerprint).toBe('https://moodle/a.pdf')
    expect(result.state.suppressUntilUrlChange).toBe(null)
  })

  it('clears then holds stale previous-student links after userid changes', () => {
    let state = createListPublishState()
    state = planSubmissionListPublish(state, 'user:1', [
      'https://moodle/file1.pdf',
    ]).state

    // URL/userid moved to student 2; DOM still shows student 1 files.
    const clear = planSubmissionListPublish(state, 'user:2', [
      'https://moodle/file1.pdf',
    ])
    expect(clear.action).toBe('clear-stale')
    expect(clear.state.lastStudentKey).toBe('user:2')
    expect(clear.state.suppressUntilUrlChange).toBe('https://moodle/file1.pdf')
    expect(clear.state.lastUrlFingerprint).toBe('https://moodle/file1.pdf')

    // Further DOM churn before links swap must keep clearing the strip.
    const hold = planSubmissionListPublish(clear.state, 'user:2', [
      'https://moodle/file1.pdf',
    ])
    expect(hold.action).toBe('hold-stale')
    expect(hold.state.suppressUntilUrlChange).toBe('https://moodle/file1.pdf')

    // DOM catches up with student 2 files.
    const publish = planSubmissionListPublish(hold.state, 'user:2', [
      'https://moodle/file2.pdf',
    ])
    expect(publish.action).toBe('publish')
    expect(publish.state.suppressUntilUrlChange).toBe(null)
    expect(publish.state.lastUrlFingerprint).toBe('https://moodle/file2.pdf')
  })

  it('publishes when student and file urls change together', () => {
    let state = createListPublishState()
    state = planSubmissionListPublish(state, 'user:1', [
      'https://moodle/file1.pdf',
    ]).state

    const result = planSubmissionListPublish(state, 'user:2', [
      'https://moodle/file2.pdf',
    ])
    expect(result.action).toBe('publish')
    expect(result.state.lastStudentKey).toBe('user:2')
    expect(result.state.lastUrlFingerprint).toBe('https://moodle/file2.pdf')
  })

  it('publishes an empty list when the DOM has no files after a student change', () => {
    let state = createListPublishState()
    state = planSubmissionListPublish(state, 'user:1', [
      'https://moodle/file1.pdf',
    ]).state

    const result = planSubmissionListPublish(state, 'user:2', [])
    expect(result.action).toBe('publish')
    expect(result.state.lastUrlFingerprint).toBe('')
    expect(result.state.suppressUntilUrlChange).toBe(null)
  })

  it('re-publishes the same student when the file set changes', () => {
    let state = createListPublishState()
    state = planSubmissionListPublish(state, 'user:1', [
      'https://moodle/a.pdf',
    ]).state

    const result = planSubmissionListPublish(state, 'user:1', [
      'https://moodle/a.pdf',
      'https://moodle/b.pdf',
    ])
    expect(result.action).toBe('publish')
    expect(result.state.lastUrlFingerprint).toBe(
      'https://moodle/a.pdf\nhttps://moodle/b.pdf',
    )
  })
})
