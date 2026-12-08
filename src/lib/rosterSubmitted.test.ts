import { describe, expect, it } from 'vitest'
import { studentHasSubmitted, submittedRosterStudents } from './rosterSubmitted'
import type { RosterStudent } from './types'

function student(
  overrides: Partial<RosterStudent> & Pick<RosterStudent, 'userid'>,
): RosterStudent {
  return {
    name: 'Student',
    files: [],
    ...overrides,
  }
}

describe('studentHasSubmitted', () => {
  it('accepts Submitted for grading', () => {
    expect(
      studentHasSubmitted(student({ userid: '1', status: 'Submitted for grading' })),
    ).toBe(true)
  })

  it('rejects Draft (not submitted) even though the word submitted appears', () => {
    expect(
      studentHasSubmitted(student({ userid: '1', status: 'Draft (not submitted)' })),
    ).toBe(false)
  })

  it('rejects No submission', () => {
    expect(studentHasSubmitted(student({ userid: '1', status: 'No submission' }))).toBe(
      false,
    )
  })

  it('rejects Nothing submitted', () => {
    expect(
      studentHasSubmitted(student({ userid: '1', status: 'Nothing submitted yet' })),
    ).toBe(false)
  })

  it('accepts Graded even with no file links', () => {
    expect(studentHasSubmitted(student({ userid: '1', status: 'Graded', files: [] }))).toBe(
      true,
    )
  })

  it('accepts Reopened', () => {
    expect(studentHasSubmitted(student({ userid: '1', status: 'Reopened' }))).toBe(true)
  })

  it('falls back to files when status is empty', () => {
    expect(studentHasSubmitted(student({ userid: '1', files: [] }))).toBe(false)
    expect(
      studentHasSubmitted(
        student({
          userid: '1',
          files: [{ url: 'https://moodle.example/a.pdf', filename: 'a.pdf' }],
        }),
      ),
    ).toBe(true)
  })

  it('lets negative status win over files', () => {
    expect(
      studentHasSubmitted(
        student({
          userid: '1',
          status: 'No submission',
          files: [{ url: 'https://moodle.example/a.pdf', filename: 'a.pdf' }],
        }),
      ),
    ).toBe(false)
  })
})

describe('submittedRosterStudents', () => {
  it('keeps only submitted rows', () => {
    const rows = [
      student({ userid: '1', status: 'Submitted for grading' }),
      student({ userid: '2', status: 'No submission' }),
      student({
        userid: '3',
        files: [{ url: 'https://moodle.example/b.txt', filename: 'b.txt' }],
      }),
    ]
    expect(submittedRosterStudents(rows).map((s) => s.userid)).toEqual(['1', '3'])
  })
})
