import { groupFilterKey } from '../lib/groupFilterStore'
import { STORAGE_KEYS, type RosterGroup, type RosterStudent } from '../lib/types'
import { detectRowUserId, findGradingTableRows } from './gradingTable'

/** Max table pages fetched per group (Moodle paginates by the user's perpage preference). */
export const MAX_GROUP_PAGES = 30
/** Cached memberships are reused for this long unless the grader clicks Refresh. */
export const GROUP_MEMBERS_TTL_MS = 60 * 60 * 1000
const AJAX_TIMEOUT_MS = 10_000
const PAGE_TIMEOUT_MS = 30_000

export function groupMembersKey(origin: string, cmid: string, groupId: string): string {
  return `${origin}::${cmid}::${groupId}`
}

function cleanText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

/** Moodle ≤ 4.4: `groups_print_activity_menu` single_select `<select name="group">`. */
export function parseGroupsFromSelect(doc: ParentNode): RosterGroup[] {
  const select = doc.querySelector('select[name="group"]')
  if (!(select instanceof HTMLSelectElement)) return []
  const out: RosterGroup[] = []
  const seen = new Set<string>()
  for (const option of Array.from(select.options)) {
    const id = option.value.trim()
    if (!/^\d+$/.test(id) || id === '0' || seen.has(id)) continue
    const name = cleanText(option.textContent)
    if (!name) continue
    seen.add(id)
    out.push({ id, name })
  }
  return out
}

/** Moodle 4.5+: comboboxsearch group selector with `<input type="hidden" name="group">`. */
export function hasComboboxGroupSelector(doc: ParentNode): boolean {
  return Boolean(
    doc.querySelector(
      '.groupsearchwidget input[name="group"], [data-region="groupselector"] input[name="group"], .group-search input[name="group"]',
    ),
  )
}

/** Active Moodle group for this assignment (0 = all participants), if visible on the page. */
export function detectActiveGroupId(doc: ParentNode, href: string): string | undefined {
  const select = doc.querySelector('select[name="group"]')
  if (select instanceof HTMLSelectElement && /^\d+$/.test(select.value)) return select.value
  const hidden = doc.querySelector(
    '.groupsearchwidget input[name="group"], [data-region="groupselector"] input[name="group"], .group-search input[name="group"]',
  )
  if (hidden instanceof HTMLInputElement && /^\d+$/.test(hidden.value)) return hidden.value
  try {
    const fromUrl = new URL(href).searchParams.get('group')
    if (fromUrl && /^\d+$/.test(fromUrl)) return fromUrl
  } catch {
    // ignore
  }
  return undefined
}

export function detectCourseId(doc: Document): string | undefined {
  const match = /(?:^|\s)course-(\d+)(?:\s|$)/.exec(doc.body?.className ?? '')
  return match?.[1]
}

export function detectSesskey(doc: ParentNode): string | undefined {
  const input = doc.querySelector('input[name="sesskey"]')
  if (input instanceof HTMLInputElement && input.value.trim()) return input.value.trim()
  for (const anchor of Array.from(doc.querySelectorAll('a[href*="sesskey="]'))) {
    try {
      const value = new URL((anchor as HTMLAnchorElement).href).searchParams.get('sesskey')
      if (value) return value
    } catch {
      // ignore
    }
  }
  return undefined
}

/** Moodle web root (supports sites installed under a sub-path). */
export function moodleRootFromHref(href: string): string {
  const url = new URL(href)
  const index = url.pathname.search(/\/mod\/assign\/view\.php$/i)
  const path = index >= 0 ? url.pathname.slice(0, index) : ''
  return `${url.origin}${path}`
}

export function parseGroupsAjaxResponse(json: unknown): RosterGroup[] {
  if (!Array.isArray(json)) return []
  const first = json[0] as { error?: unknown; data?: { groups?: unknown } } | undefined
  if (!first || first.error) return []
  const groups = first.data?.groups
  if (!Array.isArray(groups)) return []
  const out: RosterGroup[] = []
  const seen = new Set<string>()
  for (const group of groups) {
    const id = String((group as { id?: unknown })?.id ?? '').trim()
    const name = cleanText(String((group as { name?: unknown })?.name ?? ''))
    if (!/^\d+$/.test(id) || id === '0' || !name || seen.has(id)) continue
    seen.add(id)
    out.push({ id, name })
  }
  return out
}

export function gradingPageUrl(
  href: string,
  cmid: string,
  groupId: string,
  page = 0,
): string {
  const url = new URL(`${moodleRootFromHref(href)}/mod/assign/view.php`)
  url.searchParams.set('id', cmid)
  url.searchParams.set('action', 'grading')
  url.searchParams.set('group', groupId)
  if (page > 0) url.searchParams.set('page', String(page))
  return url.href
}

/** Highest zero-based `page` index linked from the grading table pagination bar. */
export function lastPageIndex(doc: ParentNode): number {
  let max = 0
  for (const anchor of Array.from(doc.querySelectorAll('.pagination a[href], .paging a[href]'))) {
    try {
      const page = Number(new URL((anchor as HTMLAnchorElement).href).searchParams.get('page'))
      if (Number.isInteger(page) && page > max) max = page
    } catch {
      // ignore
    }
  }
  return Math.min(max, MAX_GROUP_PAGES - 1)
}

export function memberUseridsFromDoc(doc: Document): string[] {
  const out: string[] = []
  for (const row of findGradingTableRows(doc)) {
    const userid = detectRowUserId(row)
    if (userid && !out.includes(userid)) out.push(userid)
  }
  return out
}

/**
 * Keep students in any selected group (union). Returns null while a selected
 * group's membership is still unknown; callers show nobody until it loads.
 */
export function filterStudentsByGroups(
  students: RosterStudent[],
  selected: readonly string[],
  members: ReadonlyMap<string, ReadonlySet<string>>,
): RosterStudent[] | null {
  if (selected.length === 0) return students
  const allowed = new Set<string>()
  for (const groupId of selected) {
    const set = members.get(groupId)
    if (!set) return null
    for (const userid of set) allowed.add(userid)
  }
  return students.filter((student) => allowed.has(student.userid))
}

export async function fetchGroupsViaAjax(
  href: string,
  sesskey: string,
  courseid: string,
  cmid: string,
): Promise<RosterGroup[]> {
  // 4.5+ registers core_group_*; 4.3/4.4 only had the core_grades_* alias.
  for (const methodname of ['core_group_get_groups_for_selector', 'core_grades_get_groups_for_selector']) {
    try {
      const url = new URL(`${moodleRootFromHref(href)}/lib/ajax/service.php`)
      url.searchParams.set('sesskey', sesskey)
      url.searchParams.set('info', methodname)
      const response = await fetch(url.href, {
        method: 'POST',
        credentials: 'same-origin',
        signal: AbortSignal.timeout(AJAX_TIMEOUT_MS),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([
          { index: 0, methodname, args: { courseid: Number(courseid), cmid: Number(cmid) } },
        ]),
      })
      if (!response.ok) continue
      const groups = parseGroupsAjaxResponse(await response.json())
      if (groups.length > 0) return groups
    } catch {
      // try the next method name
    }
  }
  return []
}

async function fetchDocument(url: string): Promise<Document> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    redirect: 'follow',
    signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`Moodle returned HTTP ${response.status}`)
  const html = await response.text()
  return new DOMParser().parseFromString(html, 'text/html')
}

async function fetchGroupMemberIds(href: string, cmid: string, groupId: string): Promise<string[]> {
  const first = await fetchDocument(gradingPageUrl(href, cmid, groupId))
  if (first.body?.id === 'page-login-index') {
    throw new Error('Moodle session expired. Reload the grading page.')
  }
  const userids = new Set(memberUseridsFromDoc(first))
  const last = lastPageIndex(first)
  for (let page = 1; page <= last; page++) {
    const doc = await fetchDocument(gradingPageUrl(href, cmid, groupId, page))
    for (const userid of memberUseridsFromDoc(doc)) userids.add(userid)
  }
  return [...userids]
}

interface CachedMembers {
  userids: string[]
  fetchedAt: number
}

// chrome.storage.local: content scripts cannot use storage.session without setAccessLevel.
async function readMembersCache(): Promise<Record<string, CachedMembers>> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.groupMembers)
  const map = result[STORAGE_KEYS.groupMembers] as Record<string, CachedMembers> | undefined
  return map && typeof map === 'object' ? { ...map } : {}
}

async function writeMembersCache(
  map: Record<string, CachedMembers>,
  now: () => number,
): Promise<void> {
  for (const [key, entry] of Object.entries(map)) {
    if (!entry || now() - entry.fetchedAt >= GROUP_MEMBERS_TTL_MS) delete map[key]
  }
  await chrome.storage.local.set({ [STORAGE_KEYS.groupMembers]: map })
}

export async function clearGroupMembersCache(origin: string, cmid: string): Promise<void> {
  const map = await readMembersCache()
  const prefix = `${groupFilterKey(origin, cmid)}::`
  for (const key of Object.keys(map)) {
    if (key.startsWith(prefix)) delete map[key]
  }
  await writeMembersCache(map, Date.now)
}

/**
 * Resolve members for each group id. Fetching `group=<id>` changes Moodle's
 * session active group, so the original group is always restored afterwards.
 */
export async function loadGroupMembers(
  href: string,
  cmid: string,
  groupIds: readonly string[],
  restoreGroupId: string,
  now: () => number = Date.now,
  onRestoreFailed?: () => void,
): Promise<Map<string, Set<string>>> {
  const origin = new URL(href).origin
  const cache = await readMembersCache()
  const out = new Map<string, Set<string>>()
  const missing: string[] = []
  for (const groupId of groupIds) {
    const cached = cache[groupMembersKey(origin, cmid, groupId)]
    if (cached && now() - cached.fetchedAt < GROUP_MEMBERS_TTL_MS && Array.isArray(cached.userids)) {
      out.set(groupId, new Set(cached.userids))
    } else {
      missing.push(groupId)
    }
  }
  if (missing.length === 0) return out

  try {
    for (const groupId of missing) {
      const userids = await fetchGroupMemberIds(href, cmid, groupId)
      out.set(groupId, new Set(userids))
      cache[groupMembersKey(origin, cmid, groupId)] = { userids, fetchedAt: now() }
    }
  } finally {
    let restored = false
    try {
      const response = await fetch(gradingPageUrl(href, cmid, restoreGroupId), {
        credentials: 'same-origin',
        redirect: 'follow',
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      })
      restored = response.ok
    } catch {
      restored = false
    }
    if (!restored) onRestoreFailed?.()
  }
  await writeMembersCache(cache, now)
  return out
}
