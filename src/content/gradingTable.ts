import { detectCmid } from '../lib/moodleContext'
import type { ExtensionResponse, RosterStudent, SubmissionFile } from '../lib/types'
import { detectSubmissionLinks } from './linkDetect'
import { pickPrimarySubmission, rankSubmissionLinks } from './scoreLink'

const QUICKGRADE_NAME = /^quickgrade_(\d+)$/
const SELECT_USER_ID = /^selectuser_(\d+)$/
const GRADEMODIFIED_NAME = /^grademodified_(\d+)$/

/** True when the open page is Moodle's View all submissions grading table. */
export function isGradingTablePage(
  href: string = typeof location !== 'undefined' ? location.href : '',
): boolean {
  try {
    const url = new URL(href)
    if (!/\/mod\/assign\/view\.php$/i.test(url.pathname)) return false
    const action = url.searchParams.get('action')
    return action === 'grading'
  } catch {
    return false
  }
}

/**
 * Moodle's intermediate page after quickgrading Save
 * ("The grade changes were saved" + Continue).
 *
 * Must NOT match the real grading table (action=grading) — that page also
 * contains "Quick grading" text and action=grading links, which caused an
 * infinite reload when we auto-clicked Continue there.
 */
export function isQuickGradingResultPage(
  href: string = typeof location !== 'undefined' ? location.href : '',
  doc?: Document,
): boolean {
  let action: string | null = null
  try {
    const url = new URL(href)
    if (!/\/mod\/assign\/view\.php$/i.test(url.pathname)) return false
    action = url.searchParams.get('action')
  } catch {
    return false
  }

  // Never treat the live grading table as a result page.
  if (action === 'grading') return false

  if (action === 'quickgradingresult' || action === 'savegradingresult') return true

  // DOM fallback only when action is missing/other — require Moodle's
  // continuebutton region + the saved-grades notification (not "Quick grading").
  const root = doc ?? (typeof document !== 'undefined' ? document : undefined)
  if (!root?.body) return false
  if (!root.querySelector('.continuebutton')) return false
  const notice = (
    root.querySelector('.notifysuccess, .alert-success, [role="alert"]')?.textContent ??
    ''
  ).replace(/\s+/g, ' ')
  return /grade changes were saved|grading changes saved/i.test(notice)
}

/**
 * Moodle continue_button → control back to action=grading.
 * Only search inside `.continuebutton` so grading-table links are never clicked.
 */
export function findContinueToGradingControl(doc: Document = document): HTMLElement | null {
  const regions = Array.from(doc.querySelectorAll('.continuebutton'))
  for (const region of regions) {
    const anchors = Array.from(region.querySelectorAll('a[href]')) as HTMLAnchorElement[]
    for (const anchor of anchors) {
      try {
        const url = new URL(
          anchor.href,
          typeof location !== 'undefined' ? location.href : anchor.href,
        )
        if (
          /\/mod\/assign\/view\.php$/i.test(url.pathname) &&
          url.searchParams.get('action') === 'grading'
        ) {
          return anchor
        }
      } catch {
        // ignore
      }
    }

    const forms = Array.from(region.querySelectorAll('form')) as HTMLFormElement[]
    for (const form of forms) {
      try {
        const actionUrl = new URL(
          form.getAttribute('action') || '',
          typeof location !== 'undefined' ? location.href : undefined,
        )
        const actionField = form.querySelector('input[name="action"]')
        const actionValue =
          actionUrl.searchParams.get('action') ||
          (actionField instanceof HTMLInputElement ? actionField.value : '')
        if (
          /\/mod\/assign\/view\.php$/i.test(actionUrl.pathname) &&
          actionValue === 'grading'
        ) {
          const submit =
            form.querySelector('button[type="submit"], input[type="submit"]') ??
            form.querySelector('button')
          if (submit instanceof HTMLElement) return submit
        }
      } catch {
        // ignore
      }
    }

    const labeled = region.querySelector(
      'button[type="submit"], input[type="submit"], a.btn, button',
    )
    if (labeled instanceof HTMLElement) {
      const label = (
        labeled.textContent ||
        (labeled instanceof HTMLInputElement ? labeled.value : '') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
      if (label === 'continue' || label.includes('continue')) return labeled
    }
  }

  return null
}

/** Click Moodle Continue so the grader returns to the submissions table. */
export function clickContinueToGrading(doc: Document = document): boolean {
  // Hard stop: never navigate while already on the grading table.
  if (isGradingTablePage()) return false
  const control = findContinueToGradingControl(doc)
  if (!control) return false
  control.click()
  return true
}

/** Extract Moodle userid from a grading-table row. */
export function detectRowUserId(row: Element): string | undefined {
  const quick = row.querySelector('input.quickgrade[name], input[name^="quickgrade_"]')
  if (quick instanceof HTMLInputElement || quick instanceof HTMLSelectElement) {
    const match = QUICKGRADE_NAME.exec(quick.name)
    if (match?.[1]) return match[1]
  }

  for (const input of Array.from(row.querySelectorAll('input[id], input[name]'))) {
    if (!(input instanceof HTMLInputElement)) continue
    const fromId = SELECT_USER_ID.exec(input.id)
    if (fromId?.[1]) return fromId[1]
    const fromName = GRADEMODIFIED_NAME.exec(input.name)
    if (fromName?.[1]) return fromName[1]
    if (input.name === 'selectedusers' && /^\d+$/.test(input.value)) return input.value
  }

  const userLink = row.querySelector(
    'a[href*="/user/view.php"][href*="id="], a[href*="action=grader"][href*="userid="]',
  )
  if (userLink instanceof HTMLAnchorElement) {
    try {
      const url = new URL(userLink.href)
      const userid = url.searchParams.get('userid') ?? url.searchParams.get('id')
      if (userid && /^\d+$/.test(userid)) return userid
    } catch {
      // ignore
    }
  }

  return undefined
}

/**
 * Institutional ids may be plain digits (`244279`) or a 2-char cohort prefix
 * plus digits (`2R274169`). Display/storage always keeps digits only (`274169`).
 */
export function parseIdentityFromFullnameText(text: string): {
  name: string
  idnumber?: string
} {
  const cleaned = text.replace(/\s+/g, ' ').trim()
  if (!cleaned) return { name: '' }

  const plain = cleaned.match(/^(\d{4,})\s+(.+)$/)
  if (plain?.[1] && plain[2]) {
    return { idnumber: plain[1], name: plain[2].trim() }
  }

  // e.g. "2R274169 Rouvan Ihab …" → id 274169
  const prefixed = cleaned.match(/^\d[A-Za-z](\d{4,})\s+(.+)$/)
  if (prefixed?.[1] && prefixed[2]) {
    return { idnumber: prefixed[1], name: prefixed[2].trim() }
  }

  return { name: cleaned }
}

/** Strip a cohort prefix like `2R` when an idnumber was stored raw. */
export function displayStudentIdnumber(idnumber: string | undefined): string | undefined {
  if (!idnumber) return undefined
  const trimmed = idnumber.trim()
  if (!trimmed) return undefined
  const prefixed = trimmed.match(/^\d[A-Za-z](\d{4,})$/)
  return prefixed?.[1] ?? trimmed
}

function rowFullnameText(row: Element): string {
  const picture = row.querySelector('img.userpicture')
  const title = picture?.getAttribute('title')?.trim() || picture?.getAttribute('alt')?.trim()
  if (title) return title

  const profileLink = row.querySelector(
    'a[href*="/user/view.php"], a[data-action="view-user"], td .fullname a, td.c1 a',
  )
  if (profileLink?.textContent?.trim()) {
    return profileLink.textContent.replace(/\s+/g, ' ').trim()
  }

  const firstDataCell = row.querySelector('td')
  return (firstDataCell?.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function rowProfileImageUrl(row: Element): string | undefined {
  const picture = row.querySelector('img.userpicture')
  if (!(picture instanceof HTMLImageElement)) return undefined
  const src = picture.currentSrc || picture.src
  return src || undefined
}

function rowGrade(row: Element, userid: string): { grade?: string; gradeMax?: string } {
  const input =
    row.querySelector(`input[name="quickgrade_${userid}"]`) ??
    row.querySelector('input.quickgrade')
  let grade: string | undefined
  if (input instanceof HTMLInputElement) {
    grade = input.value.trim() || undefined
  } else if (input instanceof HTMLSelectElement) {
    grade = input.value.trim() || undefined
  }

  const gradeCell = input?.closest('td') ?? row.querySelector('td')
  const cellText = (gradeCell?.textContent ?? '').replace(/\s+/g, ' ')
  const maxMatch = cellText.match(/\/\s*([\d.,]+)/)
  const gradeMax = maxMatch?.[1]?.trim()

  return { grade, gradeMax }
}

function rowFeedbackComment(row: Element, userid: string): string | undefined {
  const textarea = row.querySelector(`textarea[name="quickgrade_comments_${userid}"]`)
  if (!(textarea instanceof HTMLTextAreaElement)) return undefined
  return textarea.value
}

function rowStatus(row: Element): string | undefined {
  const status =
    row.querySelector('.submissionstatussubmitted, .submissionstatus, [class*="submissionstatus"]')
      ?.textContent ?? row.querySelector('.badge')?.textContent
  const cleaned = status?.replace(/\s+/g, ' ').trim()
  return cleaned || undefined
}

function rowFiles(row: Element): SubmissionFile[] {
  const links = detectSubmissionLinks(row)
  return rankSubmissionLinks(links).map((link) => ({
    url: link.url,
    filename: link.filename,
  }))
}

/** Candidate data rows inside Moodle's grading table on the current page. */
export function findGradingTableRows(doc: Document = document): Element[] {
  const table =
    doc.querySelector('table.gradingtable') ??
    doc.querySelector('form#quickgradingform table.generaltable') ??
    doc.querySelector('form.mform table.generaltable') ??
    doc.querySelector('table.generaltable')

  if (!table) return []

  const bodies = table.querySelectorAll('tbody')
  const rowRoots = bodies.length > 0 ? Array.from(bodies) : [table]
  const rows: Element[] = []
  for (const root of rowRoots) {
    for (const row of Array.from(root.querySelectorAll(':scope > tr'))) {
      if (row.querySelector('th')) continue
      if (!detectRowUserId(row)) continue
      rows.push(row)
    }
  }
  return rows
}

export function scrapeGradingTableRows(doc: Document = document): RosterStudent[] {
  const students: RosterStudent[] = []
  const seen = new Set<string>()

  for (const row of findGradingTableRows(doc)) {
    const userid = detectRowUserId(row)
    if (!userid || seen.has(userid)) continue
    seen.add(userid)

    const identity = parseIdentityFromFullnameText(rowFullnameText(row))
    const { grade, gradeMax } = rowGrade(row, userid)
    students.push({
      userid,
      name: identity.name || `User ${userid}`,
      idnumber: identity.idnumber,
      profileImageUrl: rowProfileImageUrl(row),
      grade,
      gradeMax,
      feedbackComment: rowFeedbackComment(row, userid),
      status: rowStatus(row),
      files: rowFiles(row),
    })
  }

  return students
}

export function findQuickGradeInput(
  doc: Document,
  userid: string,
): HTMLInputElement | HTMLSelectElement | null {
  const named = doc.querySelector(`[name="quickgrade_${userid}"]`)
  if (named instanceof HTMLInputElement || named instanceof HTMLSelectElement) return named
  return null
}

export function findQuickGradeCommentInput(
  doc: Document,
  userid: string,
): HTMLTextAreaElement | null {
  const named = doc.querySelector(`textarea[name="quickgrade_comments_${userid}"]`)
  if (named instanceof HTMLTextAreaElement) return named
  return null
}

export function findQuickGradeSaveControl(doc: Document = document): HTMLElement | null {
  const namedInput = doc.querySelector(
    'input[name="savequickgrades"], button[name="savequickgrades"]',
  )
  if (namedInput instanceof HTMLElement) return namedInput

  const sticky = doc.querySelector(
    '[data-region="quick-grading-save"] button[type="submit"], [data-region="quick-grading-save"] input[type="submit"]',
  )
  if (sticky instanceof HTMLElement) return sticky

  const form = doc.querySelector('#quickgradingform, form.mform')
  if (form) {
    const inForm = form.querySelector(
      'input[name="savequickgrades"], button[name="savequickgrades"]',
    )
    if (inForm instanceof HTMLElement) return inForm
  }

  return null
}

/** Accept Moodle numeric grade text (optional decimals / locale comma). */
export function isValidQuickGradeValue(grade: string): boolean {
  const trimmed = grade.trim()
  if (!trimmed) return false
  return /^-?\d+(?:[.,]\d+)?$/.test(trimmed)
}

export function isMoodleUserId(userid: string): boolean {
  return /^\d+$/.test(userid)
}

/** Set the quickgrade field for one student. Does not submit. */
export function applyQuickGradeValue(
  doc: Document,
  userid: string,
  grade: string,
): { ok: true } | { ok: false; error: string } {
  if (!isMoodleUserId(userid)) {
    return { ok: false, error: 'Invalid student userid.' }
  }
  if (!isValidQuickGradeValue(grade)) {
    return { ok: false, error: 'Enter a numeric grade before saving.' }
  }
  const input = findQuickGradeInput(doc, userid)
  if (!input) {
    return {
      ok: false,
      error: 'Quick grade field not found. Turn on Quick grading on the Moodle page.',
    }
  }
  if (input instanceof HTMLInputElement && input.disabled) {
    return { ok: false, error: 'Grade field is disabled for this student.' }
  }
  if (input instanceof HTMLSelectElement && input.disabled) {
    return { ok: false, error: 'Grade field is disabled for this student.' }
  }

  input.value = grade.trim().replace(',', '.')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return { ok: true }
}

/** Set the Feedback comments textarea for one student. Does not submit. */
export function applyQuickGradeComment(
  doc: Document,
  userid: string,
  comment: string,
): { ok: true } | { ok: false; error: string } {
  if (!isMoodleUserId(userid)) {
    return { ok: false, error: 'Invalid student userid.' }
  }
  const input = findQuickGradeCommentInput(doc, userid)
  if (!input) {
    return {
      ok: false,
      error:
        'Feedback comments field not found. Enable the Feedback comments column on the Moodle grading table (Quick grading).',
    }
  }

  input.value = comment
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return { ok: true }
}

/**
 * Write one quick grade (and optional feedback comment) then click Moodle's Save.
 * Moodle will POST the whole form and reload — callers should expect the tab to navigate.
 *
 * `comment` omitted → grade-only (do not touch the comment field).
 * `comment` string (including `''`) → write raw value when the textarea exists.
 * Non-empty (after trim) comment with a missing textarea fails without mutating
 * the grade field or clicking Save. Empty/whitespace-only + missing field → grade-only.
 */
export function saveQuickGrade(
  doc: Document,
  userid: string,
  grade: string,
  comment?: string,
): ExtensionResponse {
  // Require the comment field before touching the grade when a real comment is sent.
  // Otherwise a failed comment write would leave the grade input dirty for a later form Save.
  if (comment !== undefined && comment.trim() !== '') {
    if (!findQuickGradeCommentInput(doc, userid)) {
      return {
        ok: false,
        error:
          'Feedback comments field not found. Enable the Feedback comments column on the Moodle grading table (Quick grading).',
      }
    }
  }

  const applied = applyQuickGradeValue(doc, userid, grade)
  if (!applied.ok) return applied

  if (comment !== undefined) {
    const commentInput = findQuickGradeCommentInput(doc, userid)
    if (commentInput) {
      // Write the raw string (including '' to clear); trim was only for the require-field check.
      const commented = applyQuickGradeComment(doc, userid, comment)
      if (!commented.ok) return commented
    }
    // Empty/whitespace comment + missing field: proceed grade-only.
  }

  const save = findQuickGradeSaveControl(doc)
  if (!save) {
    return {
      ok: false,
      error: 'Moodle Save button not found on the grading table.',
    }
  }
  save.click()
  return { ok: true }
}

export interface BulkQuickGradeItem {
  userid: string
  grade: string
  comment?: string
}

/**
 * Validate all items, then apply every grade/comment, then click Save once.
 * Fail closed: if any item is invalid, do not mutate the DOM or click Save.
 */
export function saveQuickGradesBulk(
  doc: Document,
  items: BulkQuickGradeItem[],
): ExtensionResponse {
  if (items.length === 0) {
    return { ok: false, error: 'No pending grades to send.' }
  }

  const errors: string[] = []
  for (const item of items) {
    if (!isMoodleUserId(item.userid)) {
      errors.push(`Invalid userid ${item.userid}.`)
      continue
    }
    if (!isValidQuickGradeValue(item.grade)) {
      errors.push(`User ${item.userid}: enter a numeric grade.`)
      continue
    }
    const gradeInput = findQuickGradeInput(doc, item.userid)
    if (!gradeInput) {
      errors.push(
        `User ${item.userid}: quick grade field not found on this page.`,
      )
      continue
    }
    if (gradeInput.disabled) {
      errors.push(`User ${item.userid}: grade field is disabled.`)
      continue
    }
    if (item.comment !== undefined && item.comment.trim() !== '') {
      if (!findQuickGradeCommentInput(doc, item.userid)) {
        errors.push(
          `User ${item.userid}: Feedback comments column not available.`,
        )
      }
    }
  }

  if (errors.length > 0) {
    const shown = errors.slice(0, 5).join(' ')
    const more = errors.length > 5 ? ` (+${errors.length - 5} more)` : ''
    return { ok: false, error: `${shown}${more}` }
  }

  const save = findQuickGradeSaveControl(doc)
  if (!save) {
    return {
      ok: false,
      error: 'Moodle Save button not found on the grading table.',
    }
  }

  for (const item of items) {
    const applied = applyQuickGradeValue(doc, item.userid, item.grade)
    if (!applied.ok) return applied

    if (item.comment !== undefined) {
      const commentInput = findQuickGradeCommentInput(doc, item.userid)
      if (commentInput) {
        const commented = applyQuickGradeComment(doc, item.userid, item.comment)
        if (!commented.ok) return commented
      }
    }
  }

  save.click()
  return { ok: true }
}

export function findStudentRow(doc: Document, userid: string): Element | null {
  for (const row of findGradingTableRows(doc)) {
    if (detectRowUserId(row) === userid) return row
  }
  return null
}

export function filesForRosterStudent(student: RosterStudent): SubmissionFile[] {
  return student.files.slice()
}

export function primaryFileForStudent(student: RosterStudent): SubmissionFile | undefined {
  return student.files[0]
}

/**
 * Cap same-student sibling prefetch so large multi-file submissions do not
 * flood the network. Ahead-window students still prefetch all files.
 */
export const MAX_SIBLING_PREFETCH = 3

export function siblingPrefetchFiles<T extends { url: string }>(
  files: readonly T[],
  activeUrl: string,
  limit = MAX_SIBLING_PREFETCH,
): T[] {
  const capped = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : MAX_SIBLING_PREFETCH
  return files.filter((file) => file.url !== activeUrl).slice(0, capped)
}

/** Neighbor primary files for prefetch around the selected index. */
export function neighborPrefetchFiles(
  students: RosterStudent[],
  selectedUserid: string,
  radius = 2,
): SubmissionFile[] {
  const index = students.findIndex((s) => s.userid === selectedUserid)
  if (index < 0) return []
  const out: SubmissionFile[] = []
  const seen = new Set<string>()
  for (let i = index - radius; i <= index + radius; i++) {
    if (i < 0 || i >= students.length || i === index) continue
    const student = students[i]
    if (!student) continue
    const primary = student.files[0]
    if (!primary || seen.has(primary.url)) continue
    seen.add(primary.url)
    out.push(primary)
  }
  return out
}

/** Next N students ahead on the current roster (all files for each student, deduped by URL). */
export function aheadPrefetchFiles(
  students: RosterStudent[],
  selectedUserid: string,
  count: number,
): SubmissionFile[] {
  const index = students.findIndex((s) => s.userid === selectedUserid)
  if (index < 0 || count <= 0) return []
  const out: SubmissionFile[] = []
  const seen = new Set<string>()
  const limit = Math.min(students.length, index + 1 + Math.floor(count))
  for (let i = index + 1; i < limit; i++) {
    const student = students[i]
    if (!student) continue
    for (const file of student.files) {
      if (!file || seen.has(file.url)) continue
      seen.add(file.url)
      out.push(file)
    }
  }
  return out
}

export function buildRosterPayload(doc: Document = document): {
  cmid?: string
  students: RosterStudent[]
} {
  return {
    cmid: detectCmid(
      typeof location !== 'undefined' ? location.href : undefined,
    ),
    students: scrapeGradingTableRows(doc),
  }
}

/** Prefer pickPrimarySubmission when anchors exist in the row. */
export function pickRowPrimaryFile(row: Element): SubmissionFile | undefined {
  const links = detectSubmissionLinks(row)
  const primary = pickPrimarySubmission(links)
  if (!primary) return undefined
  return { url: primary.url, filename: primary.filename }
}
