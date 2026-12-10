import { describe, expect, it } from 'vitest'
import { ONLINE_TEXT_FILENAME, onlineTextUrl } from '../lib/mime'
import { pickPrimarySubmission, scoreLink } from './scoreLink'

const online = {
  url: onlineTextUrl('https://moodle.example/mod/assign/view.php?id=5', '5', '9'),
  filename: ONLINE_TEXT_FILENAME,
}
const file = (name: string) => ({
  url: `https://moodle.example/pluginfile.php/1/assignsubmission_file/submission_files/2/${name}`,
  filename: name,
})

describe('scoreLink with online text', () => {
  it('ranks submission files above online text', () => {
    for (const name of ['essay.pdf', 'code.py', 'photo.png', 'answer.txt', 'data.csv']) {
      expect(scoreLink(file(name))).toBeGreaterThan(scoreLink(online))
      expect(pickPrimarySubmission([online, file(name)])).toEqual(file(name))
    }
  })

  it('picks online text when it is the only entry', () => {
    expect(pickPrimarySubmission([online])).toBe(online)
  })

  it('preferredKind onlinetext boosts it above files', () => {
    const pref = { preferredKind: 'onlinetext' as const }
    expect(scoreLink(online, pref)).toBeGreaterThan(scoreLink(file('essay.pdf'), pref))
    expect(pickPrimarySubmission([file('essay.pdf'), online], pref)).toBe(online)
  })
})
