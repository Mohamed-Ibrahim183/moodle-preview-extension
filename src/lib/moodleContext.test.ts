import { describe, expect, it } from 'vitest'
import {
  detectStudentKeyFromPage,
  detectStudentLabelFromPage,
  detectUserIdFromHref,
} from './moodleContext'

describe('detectUserIdFromHref', () => {
  it('reads userid from the query string', () => {
    expect(
      detectUserIdFromHref(
        'https://moodle.example.edu/mod/assign/view.php?id=12&action=grader&userid=42',
      ),
    ).toBe('42')
  })

  it('returns undefined without a numeric userid', () => {
    expect(detectUserIdFromHref('https://moodle.example.edu/mod/assign/view.php?id=12')).toBe(
      undefined,
    )
    expect(
      detectUserIdFromHref(
        'https://moodle.example.edu/mod/assign/view.php?id=12&userid=alice',
      ),
    ).toBe(undefined)
  })
})

describe('detectStudentLabelFromPage', () => {
  it('prefers userpicture title', () => {
    document.body.innerHTML = `
      <img class="userpicture" title="Ada Lovelace" alt="Picture of Ada" />
      <div class="page-header-headings"><h1>Grading: Lab 1</h1></div>
    `
    expect(detectStudentLabelFromPage('https://moodle/x', document)).toBe('Ada Lovelace')
  })

  it('falls back to userpicture alt', () => {
    document.body.innerHTML = `<img class="userpicture" alt="Grace Hopper" />`
    expect(detectStudentLabelFromPage(undefined, document)).toBe('Grace Hopper')
  })

  it('uses assign fullname selectors when picture is missing', () => {
    document.body.innerHTML = `
      <div data-region="user-info"><span class="fullname">Alan Turing</span></div>
    `
    expect(detectStudentLabelFromPage(undefined, document)).toBe('Alan Turing')
  })

  it('strips Grading prefixes from page headings', () => {
    document.body.innerHTML = `
      <div class="page-header-headings"><h1>Grading: Katherine Johnson</h1></div>
    `
    expect(detectStudentLabelFromPage(undefined, document)).toBe('Katherine Johnson')
  })

  it('reads the selected userid option when picture and fullname are missing', () => {
    document.body.innerHTML = `
      <select name="userid">
        <option value="1">Other Student</option>
        <option value="2" selected>Margaret Hamilton</option>
      </select>
    `
    expect(detectStudentLabelFromPage(undefined, document)).toBe('Margaret Hamilton')
  })

  it('rejects placeholder labels like Student', () => {
    document.body.innerHTML = `<img class="userpicture" title="Student" />`
    expect(detectStudentLabelFromPage(undefined, document)).toBe(undefined)
  })

  it('returns undefined when nothing useful is present', () => {
    document.body.innerHTML = `<main><p>No student chrome</p></main>`
    expect(detectStudentLabelFromPage(undefined, document)).toBe(undefined)
  })
})

describe('detectStudentKeyFromPage', () => {
  it('still prefers numeric userid from the URL', () => {
    expect(
      detectStudentKeyFromPage(
        'https://moodle.example.edu/mod/assign/view.php?id=1&userid=9',
        document,
      ),
    ).toBe('user:9')
  })

  it('ignores non-numeric userid and falls back to a DOM key', () => {
    document.body.innerHTML = `<img class="userpicture" title="Ada Lovelace" />`
    expect(
      detectStudentKeyFromPage(
        'https://moodle.example.edu/mod/assign/view.php?id=1&userid=alice',
        document,
      ),
    ).toBe('dom:Ada Lovelace:/mod/assign/view.php:1')
  })

  it('falls back to a DOM-based key when userid is absent', () => {
    document.body.innerHTML = `<img class="userpicture" title="Ada Lovelace" />`
    expect(
      detectStudentKeyFromPage(
        'https://moodle.example.edu/mod/assign/view.php?id=1',
        document,
      ),
    ).toBe('dom:Ada Lovelace:/mod/assign/view.php:1')
  })

  it('uses unknown when the heading is empty', () => {
    document.body.innerHTML = `<main><p>No student chrome</p></main>`
    expect(
      detectStudentKeyFromPage(
        'https://moodle.example.edu/mod/assign/view.php?id=7',
        document,
      ),
    ).toBe('dom:unknown:/mod/assign/view.php:7')
  })
})
