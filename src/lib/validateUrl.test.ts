import { describe, expect, it } from 'vitest'
import { assertUrlAgainstOrigin } from './validateUrl'

describe('assertUrlAgainstOrigin', () => {
  const origin = 'https://moodle.example.edu'

  it('allows pluginfile URLs on the configured origin', () => {
    const url = assertUrlAgainstOrigin(
      `${origin}/pluginfile.php/1/mod_assign/submission_files/2/a.pdf`,
      origin,
    )
    expect(url.origin).toBe(origin)
  })

  it('rejects URLs outside the configured origin', () => {
    expect(() =>
      assertUrlAgainstOrigin('https://evil.example/pluginfile.php/1/a.pdf', origin),
    ).toThrow(/outside/i)
  })

  it('rejects non-file Moodle paths', () => {
    expect(() => assertUrlAgainstOrigin(`${origin}/course/view.php?id=1`, origin)).toThrow(
      /submission file/i,
    )
  })
})
