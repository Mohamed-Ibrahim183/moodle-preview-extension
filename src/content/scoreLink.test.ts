import { describe, expect, it } from 'vitest'
import { pickPrimarySubmission, scoreLink } from './scoreLink'

describe('scoreLink', () => {
  it('prefers PDFs over readme text', () => {
    const pdf = scoreLink({
      url: 'https://moodle.example/pluginfile.php/1/assignsubmission_file/submission_files/a.pdf',
      filename: 'essay.pdf',
    })
    const readme = scoreLink({
      url: 'https://moodle.example/pluginfile.php/1/assignsubmission_file/submission_files/readme.txt',
      filename: 'readme.txt',
    })
    expect(pdf).toBeGreaterThan(readme)
  })

  it('boosts preferred kind from assignment prefs', () => {
    const image = scoreLink(
      {
        url: 'https://moodle.example/pluginfile.php/1/assignsubmission_file/submission_files/a.png',
        filename: 'diagram.png',
      },
      { preferredKind: 'image' },
    )
    const pdf = scoreLink({
      url: 'https://moodle.example/pluginfile.php/1/assignsubmission_file/submission_files/a.pdf',
      filename: 'essay.pdf',
    })
    expect(image).toBeGreaterThan(pdf)
  })

  it('picks primary with archive/pptx awareness', () => {
    const primary = pickPrimarySubmission([
      {
        url: 'https://moodle.example/pluginfile.php/1/assignsubmission_file/submission_files/pack.rar',
        filename: 'pack.rar',
      },
      {
        url: 'https://moodle.example/pluginfile.php/1/assignsubmission_file/submission_files/deck.pptx',
        filename: 'deck.pptx',
      },
    ])
    expect(primary?.filename).toBe('deck.pptx')
  })
})

