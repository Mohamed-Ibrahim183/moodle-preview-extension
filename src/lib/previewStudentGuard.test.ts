import { describe, expect, it } from 'vitest'
import { shouldApplyForSelectedStudent } from './previewStudentGuard'

describe('shouldApplyForSelectedStudent', () => {
  it('applies when nothing is selected yet', () => {
    expect(
      shouldApplyForSelectedStudent(
        {},
        { studentKey: 'user:1', userid: '1' },
      ),
    ).toBe(true)
  })

  it('applies legacy payloads without student identity', () => {
    expect(
      shouldApplyForSelectedStudent({ studentKey: 'user:1', userid: '1' }, {}),
    ).toBe(true)
  })

  it('applies when studentKey matches', () => {
    expect(
      shouldApplyForSelectedStudent(
        { studentKey: 'user:2', userid: '2' },
        { studentKey: 'user:2', userid: '2' },
      ),
    ).toBe(true)
  })

  it('applies when only userid matches', () => {
    expect(
      shouldApplyForSelectedStudent(
        { userid: '9' },
        { userid: '9' },
      ),
    ).toBe(true)
  })

  it('rejects stale payload for a different student', () => {
    expect(
      shouldApplyForSelectedStudent(
        { studentKey: 'user:2', userid: '2' },
        { studentKey: 'user:1', userid: '1' },
      ),
    ).toBe(false)
  })

  it('rejects previous-student pending after switch to no-files student', () => {
    expect(
      shouldApplyForSelectedStudent(
        { studentKey: 'user:99', userid: '99' },
        { studentKey: 'user:1', userid: '1' },
      ),
    ).toBe(false)
  })
})
