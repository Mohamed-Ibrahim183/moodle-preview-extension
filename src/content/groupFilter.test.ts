import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GROUP_MEMBERS_TTL_MS,
  MAX_GROUP_PAGES,
  detectActiveGroupId,
  detectCourseId,
  detectSesskey,
  filterStudentsByGroups,
  gradingPageUrl,
  groupMembersKey,
  hasComboboxGroupSelector,
  lastPageIndex,
  loadGroupMembers,
  memberUseridsFromDoc,
  moodleRootFromHref,
  parseGroupsAjaxResponse,
  parseGroupsFromSelect,
} from './groupFilter'
import { STORAGE_KEYS, type RosterStudent } from '../lib/types'

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html')
}

function gradingRow(userid: string): string {
  return `
    <tr>
      <td><input type="checkbox" id="selectuser_${userid}" name="selectedusers" value="${userid}" /></td>
      <td><a href="/user/view.php?id=${userid}">Student ${userid}</a></td>
      <td><input type="text" class="quickgrade" name="quickgrade_${userid}" value="" /></td>
    </tr>`
}

function gradingPage(userids: string[], pagination = ''): string {
  return `<html><body id="page-mod-assign-grading">
    <form id="quickgradingform"><table class="generaltable gradingtable"><tbody>
      ${userids.map(gradingRow).join('')}
    </tbody></table></form>${pagination}</body></html>`
}

describe('parseGroupsFromSelect', () => {
  it('reads Moodle <=4.4 group select, excluding All participants (0)', () => {
    const doc = parse(`
      <select name="group">
        <option value="0">All participants</option>
        <option value="5" selected>  Group   A </option>
        <option value="6">Group B</option>
        <option value="6">Dup</option>
        <option value="x">Bad</option>
      </select>`)
    expect(parseGroupsFromSelect(doc)).toEqual([
      { id: '5', name: 'Group A' },
      { id: '6', name: 'Group B' },
    ])
  })

  it('returns [] without a select', () => {
    expect(parseGroupsFromSelect(parse('<p>x</p>'))).toEqual([])
  })
})

describe('combobox selector + detectActiveGroupId', () => {
  const combobox = '<div class="groupsearchwidget"><input type="hidden" name="group" value="7"></div>'

  it('detects the Moodle 4.5 combobox and its active group', () => {
    const doc = parse(combobox)
    expect(hasComboboxGroupSelector(doc)).toBe(true)
    expect(detectActiveGroupId(doc, 'https://h.example/mod/assign/view.php?id=1')).toBe('7')
  })

  it('reads the select value', () => {
    const doc = parse('<select name="group"><option value="0">All</option><option value="5" selected>A</option></select>')
    expect(hasComboboxGroupSelector(doc)).toBe(false)
    expect(detectActiveGroupId(doc, 'https://h.example/x')).toBe('5')
  })

  it('falls back to ?group= in the URL', () => {
    const doc = parse('<p>no selector</p>')
    expect(detectActiveGroupId(doc, 'https://h.example/mod/assign/view.php?id=1&group=3')).toBe('3')
    expect(detectActiveGroupId(doc, 'https://h.example/mod/assign/view.php?id=1&group=abc')).toBeUndefined()
    expect(detectActiveGroupId(doc, 'not a url')).toBeUndefined()
  })
})

describe('page context helpers', () => {
  it('detectCourseId reads body class course-<id>', () => {
    const doc = parse('<html><body class="path-mod-assign course-42 context-9"></body></html>')
    expect(detectCourseId(doc)).toBe('42')
    expect(detectCourseId(parse('<body class="coursefoo"></body>'))).toBeUndefined()
  })

  it('detectSesskey prefers the hidden input, then sesskey links', () => {
    expect(detectSesskey(parse('<input name="sesskey" value=" abc123 ">'))).toBe('abc123')
    expect(
      detectSesskey(parse('<a href="https://h.example/login/logout.php?sesskey=zz9">Log out</a>')),
    ).toBe('zz9')
    expect(detectSesskey(parse('<p>none</p>'))).toBeUndefined()
  })

  it('moodleRootFromHref supports sub-path installs', () => {
    expect(moodleRootFromHref('https://h.example/moodle/mod/assign/view.php?id=5')).toBe(
      'https://h.example/moodle',
    )
    expect(moodleRootFromHref('https://h.example/mod/assign/view.php?id=5')).toBe('https://h.example')
  })

  it('gradingPageUrl builds group/page URLs under the root', () => {
    const href = 'https://h.example/moodle/mod/assign/view.php?id=5&action=grading'
    const first = new URL(gradingPageUrl(href, '5', '7'))
    expect(first.pathname).toBe('/moodle/mod/assign/view.php')
    expect(Object.fromEntries(first.searchParams)).toEqual({ id: '5', action: 'grading', group: '7' })
    expect(new URL(gradingPageUrl(href, '5', '7', 2)).searchParams.get('page')).toBe('2')
  })
})

describe('parseGroupsAjaxResponse', () => {
  it('parses Moodle AJAX groups, excluding id 0', () => {
    expect(
      parseGroupsAjaxResponse([
        { error: false, data: { groups: [{ id: '0', name: 'All participants' }, { id: '5', name: 'G1' }, { id: 6, name: ' G2 ' }] } },
      ]),
    ).toEqual([
      { id: '5', name: 'G1' },
      { id: '6', name: 'G2' },
    ])
  })

  it('returns [] on error or bad shapes', () => {
    expect(parseGroupsAjaxResponse([{ error: true, exception: {} }])).toEqual([])
    expect(parseGroupsAjaxResponse({})).toEqual([])
    expect(parseGroupsAjaxResponse([])).toEqual([])
    expect(parseGroupsAjaxResponse([{ error: false, data: {} }])).toEqual([])
  })
})

describe('lastPageIndex', () => {
  it('returns the max page= in pagination links', () => {
    const doc = parse(`
      <nav class="pagination"><a href="https://h.example/mod/assign/view.php?id=5&page=1">2</a>
      <a href="https://h.example/mod/assign/view.php?id=5&page=3">4</a></nav>`)
    expect(lastPageIndex(doc)).toBe(3)
    expect(lastPageIndex(parse('<p></p>'))).toBe(0)
  })

  it('caps at MAX_GROUP_PAGES - 1', () => {
    const doc = parse('<ul class="pagination"><a href="https://h.example/v.php?page=999">x</a></ul>')
    expect(lastPageIndex(doc)).toBe(MAX_GROUP_PAGES - 1)
  })
})

describe('memberUseridsFromDoc', () => {
  it('extracts unique userids from grading table rows', () => {
    expect(memberUseridsFromDoc(parse(gradingPage(['41', '42', '41'])))).toEqual(['41', '42'])
    expect(memberUseridsFromDoc(parse('<p>no table</p>'))).toEqual([])
  })
})

describe('filterStudentsByGroups', () => {
  const students = ['1', '2', '3', '4'].map((userid) => ({ userid, files: [] }) as unknown as RosterStudent)
  const members = new Map([
    ['5', new Set(['1', '2'])],
    ['6', new Set(['2', '3'])],
  ])

  it('returns input when no groups are selected', () => {
    expect(filterStudentsByGroups(students, [], members)).toBe(students)
  })

  it('keeps the union of selected groups in original order', () => {
    expect(filterStudentsByGroups(students, ['6', '5'], members)?.map((s) => s.userid)).toEqual([
      '1',
      '2',
      '3',
    ])
  })

  it('returns null if any selected group membership is unknown', () => {
    expect(filterStudentsByGroups(students, ['5', '9'], members)).toBeNull()
  })
})

describe('loadGroupMembers', () => {
  const HREF = 'https://h.example/moodle/mod/assign/view.php?id=5&action=grading'
  let session: Record<string, unknown>

  beforeEach(() => {
    session = {}
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: session[key] })),
          set: vi.fn(async (values: Record<string, unknown>) => {
            Object.assign(session, structuredClone(values))
          }),
        },
      },
    })
    return () => vi.unstubAllGlobals()
  })

  function htmlResponse(html: string, status = 200): Response {
    return new Response(html, { status, headers: { 'Content-Type': 'text/html' } })
  }

  function stubFetch(pages: Record<string, string | Error>) {
    const calls: string[] = []
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input)
      calls.push(url)
      const u = new URL(url)
      const key = `${u.searchParams.get('group')}:${u.searchParams.get('page') ?? '0'}`
      const page = pages[key]
      if (page instanceof Error) throw page
      return htmlResponse(page ?? gradingPage([]))
    })
    vi.stubGlobal('fetch', fetchMock)
    return calls
  }

  const groupOf = (url: string) => new URL(url).searchParams.get('group')
  const pageOf = (url: string) => new URL(url).searchParams.get('page')

  it('fetches each group (plus extra pages), restores the original group, and caches', async () => {
    const pagination = `<div class="pagination"><a href="https://h.example/moodle/mod/assign/view.php?id=5&action=grading&page=1">2</a></div>`
    const calls = stubFetch({
      '5:0': gradingPage(['1', '2'], pagination),
      '5:1': gradingPage(['3']),
      '6:0': gradingPage(['4']),
    })
    let t = 1_000
    const result = await loadGroupMembers(HREF, '5', ['5', '6'], '0', () => t)

    expect([...result.get('5')!]).toEqual(['1', '2', '3'])
    expect([...result.get('6')!]).toEqual(['4'])
    expect(calls.map((c) => `${groupOf(c)}:${pageOf(c) ?? '0'}`)).toEqual(['5:0', '5:1', '6:0', '0:0'])
    expect(new URL(calls[0]!).pathname).toBe('/moodle/mod/assign/view.php')

    const cache = session[STORAGE_KEYS.groupMembers] as Record<string, { userids: string[]; fetchedAt: number }>
    expect(cache[groupMembersKey('https://h.example', '5', '5')]).toEqual({ userids: ['1', '2', '3'], fetchedAt: 1_000 })
    expect(cache[groupMembersKey('https://h.example', '5', '6')]?.userids).toEqual(['4'])

    // Within TTL: served from cache, no fetches (not even restore).
    calls.length = 0
    t += GROUP_MEMBERS_TTL_MS - 1
    const cached = await loadGroupMembers(HREF, '5', ['5', '6'], '0', () => t)
    expect([...cached.get('5')!]).toEqual(['1', '2', '3'])
    expect(calls).toEqual([])

    // After TTL: refetched.
    t += 2
    await loadGroupMembers(HREF, '5', ['6'], '0', () => t)
    expect(calls.map(groupOf)).toEqual(['6', '0'])
  })

  it('only fetches groups missing from cache', async () => {
    const calls = stubFetch({ '5:0': gradingPage(['1']), '6:0': gradingPage(['2']) })
    await loadGroupMembers(HREF, '5', ['5'], '7', () => 0)
    calls.length = 0
    const result = await loadGroupMembers(HREF, '5', ['5', '6'], '7', () => 10)
    expect(calls.map(groupOf)).toEqual(['6', '7'])
    expect([...result.get('5')!]).toEqual(['1'])
    expect([...result.get('6')!]).toEqual(['2'])
  })

  it('always restores the original group even when a group fetch throws', async () => {
    const calls = stubFetch({ '5:0': new Error('network down') })
    await expect(loadGroupMembers(HREF, '5', ['5', '6'], '3', () => 0)).rejects.toThrow('network down')
    expect(calls.map(groupOf)).toEqual(['5', '3'])
    expect(calls.at(-1)).toBe(gradingPageUrl(HREF, '5', '3'))
  })

  it('restores the original group when Moodle returns the login page', async () => {
    const calls = stubFetch({ '5:0': '<html><body id="page-login-index"></body></html>' })
    await expect(loadGroupMembers(HREF, '5', ['5'], '0', () => 0)).rejects.toThrow(/session expired/i)
    expect(calls.map(groupOf)).toEqual(['5', '0'])
  })

  it('restores the original group when Moodle returns an HTTP error', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        calls.push(String(input))
        return htmlResponse('err', groupOf(String(input)) === '5' ? 500 : 200)
      }),
    )
    await expect(loadGroupMembers(HREF, '5', ['5'], '0', () => 0)).rejects.toThrow(/HTTP 500/)
    expect(calls.map(groupOf)).toEqual(['5', '0'])
  })
})
