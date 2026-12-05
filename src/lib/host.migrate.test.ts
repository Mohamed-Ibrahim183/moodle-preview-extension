import { describe, expect, it } from 'vitest'
import { migrateHostConfig } from './host'

describe('migrateHostConfig', () => {
  it('migrates single-origin configs into a default profile', () => {
    const config = migrateHostConfig({ moodleOrigin: 'https://moodle.example.edu' })
    expect(config?.moodleOrigin).toBe('https://moodle.example.edu')
    expect(config?.profiles).toHaveLength(1)
    expect(config?.profiles?.[0]?.moodleOrigin).toBe('https://moodle.example.edu')
    expect(config?.activeProfileId).toBe(config?.profiles?.[0]?.id)
  })

  it('returns null for empty config', () => {
    expect(migrateHostConfig({})).toBeNull()
  })
})
