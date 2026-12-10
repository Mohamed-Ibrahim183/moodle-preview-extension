import { describe, expect, it } from 'vitest'
import { assertUrlAgainstOrigin } from './validateUrl'

describe('assertUrlAgainstOrigin with online text URLs', () => {
  const origin = 'https://moodle.example.edu'
  const online = (o: string, path = '') =>
    `${o}${path}/mod/assign/view.php?id=5&sid=9&plugin=onlinetext&action=viewpluginassignsubmission`

  it('accepts the online text view URL on the configured origin (root and sub-path)', () => {
    expect(assertUrlAgainstOrigin(online(origin), origin).origin).toBe(origin)
    expect(assertUrlAgainstOrigin(online(origin, '/moodle'), origin).pathname).toBe(
      '/moodle/mod/assign/view.php',
    )
  })

  it('still rejects other view.php actions', () => {
    expect(() =>
      assertUrlAgainstOrigin(`${origin}/mod/assign/view.php?id=5&action=grading`, origin),
    ).toThrow(/submission file/i)
    expect(() =>
      assertUrlAgainstOrigin(
        `${origin}/mod/assign/view.php?id=5&sid=9&plugin=file&action=viewpluginassignsubmission`,
        origin,
      ),
    ).toThrow(/submission file/i)
  })

  it('rejects online text URLs on another origin', () => {
    expect(() => assertUrlAgainstOrigin(online('https://evil.example'), origin)).toThrow(/outside/i)
  })
})
