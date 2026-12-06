import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  pendingForAssignment,
  pendingGradeKey,
  removePendingGrades,
  setPendingGrade,
  loadPendingGradesMap,
  getGradingModeForCmid,
  setGradingModeForCmid,
} from './pendingGrades'
import { STORAGE_KEYS } from './types'

const store: Record<string, unknown> = {}

beforeEach(() => {
  for (const key of Object.keys(store)) delete store[key]
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: store[key] })),
        set: vi.fn(async (values: Record<string, unknown>) => {
          Object.assign(store, values)
        }),
      },
    },
  })
})

describe('pendingGrades', () => {
  it('keys and stores pending grades', async () => {
    const key = pendingGradeKey('https://m.example', '9', '41')
    await setPendingGrade(key, '88', 'Nice')
    const map = await loadPendingGradesMap()
    expect(map[key]).toMatchObject({ grade: '88', comment: 'Nice' })
    const byUser = pendingForAssignment(map, 'https://m.example', '9')
    expect(byUser.get('41')?.grade).toBe('88')
  })

  it('removes synced keys', async () => {
    const a = pendingGradeKey('https://m.example', '9', '1')
    const b = pendingGradeKey('https://m.example', '9', '2')
    await setPendingGrade(a, '1', '')
    await setPendingGrade(b, '2', '')
    await removePendingGrades([a])
    const map = await loadPendingGradesMap()
    expect(map[a]).toBeUndefined()
    expect(map[b]?.grade).toBe('2')
    expect(store[STORAGE_KEYS.pendingGrades]).toBeTruthy()
  })

  it('remembers grading mode per cmid', async () => {
    expect(await getGradingModeForCmid('12')).toBe('oneByOne')
    await setGradingModeForCmid('12', 'bulkLocal')
    expect(await getGradingModeForCmid('12')).toBe('bulkLocal')
    expect(await getGradingModeForCmid(undefined)).toBe('oneByOne')
  })
})
