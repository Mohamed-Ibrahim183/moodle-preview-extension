/**
 * Guards for applying session preview/list updates only when they match the
 * student the side panel currently has selected (or when identity is unknown).
 */

export interface StudentIdentity {
  studentKey?: string
  userid?: string
}

export interface IdentifiedPayload {
  studentKey?: string
  userid?: string
}

/** True when payload has no student identity (legacy / broadcast). */
export function payloadHasStudentIdentity(payload: IdentifiedPayload): boolean {
  return Boolean(payload.studentKey || payload.userid)
}

/**
 * Whether a SUBMISSION_LIST / pendingPreview update should apply for the
 * currently selected student.
 *
 * - No current selection → apply (boot / first paint).
 * - Payload without identity → apply (legacy).
 * - Otherwise require studentKey or userid match.
 */
export function shouldApplyForSelectedStudent(
  current: StudentIdentity,
  payload: IdentifiedPayload,
): boolean {
  if (!current.studentKey && !current.userid) return true
  if (!payloadHasStudentIdentity(payload)) return true
  if (payload.studentKey && current.studentKey && payload.studentKey === current.studentKey) {
    return true
  }
  if (payload.userid && current.userid && payload.userid === current.userid) {
    return true
  }
  return false
}
