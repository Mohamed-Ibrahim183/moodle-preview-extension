import type { RosterStudent } from './types'

/**
 * True when the grading-table row looks like a real submission.
 * Prefer Moodle status text; fall back to file links for odd/empty status cells.
 */
export function studentHasSubmitted(
  student: Pick<RosterStudent, 'status' | 'files'>,
): boolean {
  const status = (student.status ?? '').trim().toLowerCase()
  if (status) {
    if (
      /\b(not\s+submitted|nothing\s+submitted|no\s+submission|draft)\b/.test(status)
    ) {
      return false
    }
    // After grading Moodle often shows "Graded" instead of "Submitted for grading".
    if (/\b(submitted|graded|reopened)\b/.test(status)) return true
  }
  return student.files.length > 0
}

export function submittedRosterStudents(
  students: readonly RosterStudent[],
): RosterStudent[] {
  return students.filter(studentHasSubmitted)
}
