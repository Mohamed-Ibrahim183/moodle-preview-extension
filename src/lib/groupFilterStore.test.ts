import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSelectedGroupIds, groupFilterKey, setSelectedGroupIds } from './groupFilterStore'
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

describe('groupFilterStore', () => {
  const origin = 'https://m.example'

  it('stores deduped numeric ids per origin+cmid', async () => {
    await setSelectedGroupIds(origin, '9', ['5', '6', '5', 'abc', '', '7x'])
    expect(await getSelectedGroupIds(origin, '9')).toEqual(['5', '6'])
    expect(await getSelectedGroupIds(origin, '10')).toEqual([])
    expect(await getSelectedGroupIds('https://other.example', '9')).toEqual([])
  })

  it('removes the key when the selection becomes empty', async () => {
    await setSelectedGroupIds(origin, '9', ['5'])
    await setSelectedGroupIds(origin, '10', ['6'])
    await setSelectedGroupIds(origin, '9', [])
    const map = store[STORAGE_KEYS.groupFilterByCmid] as Record<string, string[]>
    expect(groupFilterKey(origin, '9') in map).toBe(false)
    expect(map[groupFilterKey(origin, '10')]).toEqual(['6'])
  })

  it('cleans corrupted stored values on read', async () => {
    store[STORAGE_KEYS.groupFilterByCmid] = { [groupFilterKey(origin, '9')]: ['5', 5, null, '5', 'x'] }
    expect(await getSelectedGroupIds(origin, '9')).toEqual(['5'])
    store[STORAGE_KEYS.groupFilterByCmid] = { [groupFilterKey(origin, '9')]: 'oops' }
    expect(await getSelectedGroupIds(origin, '9')).toEqual([])
  })
})
