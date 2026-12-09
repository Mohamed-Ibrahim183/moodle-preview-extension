import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyQuickGradeComment,
  applyQuickGradeValue,
  clickContinueToGrading,
  detectRowUserId,
  findContinueToGradingControl,
  findQuickGradeCommentInput,
  findQuickGradeSaveControl,
  isGradingTablePage,
  isQuickGradingResultPage,
  isValidQuickGradeValue,
  aheadPrefetchFiles,
  neighborPrefetchFiles,
  MAX_SIBLING_PREFETCH,
  siblingPrefetchFiles,
  displayStudentIdnumber,
  parseIdentityFromFullnameText,
  saveQuickGrade,
  saveQuickGradesBulk,
  scrapeGradingTableRows,
} from './gradingTable'
import type { RosterStudent } from '../lib/types'

function mountGradingTable(html: string): void {
  document.body.innerHTML = html.replaceAll('https://moodle.example', location.origin)
}

describe('isGradingTablePage', () => {
  it('detects action=grading on assign view', () => {
    expect(
      isGradingTablePage(
        'https://moodle.example/mod/assign/view.php?id=9&action=grading&quickgrading=1',
      ),
    ).toBe(true)
  })

  it('rejects grader and non-assign pages', () => {
    expect(
      isGradingTablePage(
        'https://moodle.example/mod/assign/view.php?id=9&action=grader&userid=3',
      ),
    ).toBe(false)
    expect(isGradingTablePage('https://moodle.example/course/view.php?id=1')).toBe(false)
  })
})

describe('parseIdentityFromFullnameText', () => {
  it('splits leading institutional idnumber from name', () => {
    expect(parseIdentityFromFullnameText('244279 Ahmed Sherif Mohamed')).toEqual({
      idnumber: '244279',
      name: 'Ahmed Sherif Mohamed',
    })
  })

  it('strips a 2-char cohort prefix and keeps digits only', () => {
    expect(
      parseIdentityFromFullnameText('2R274169 Rouvan Ihab Khaled Abdou Behiry'),
    ).toEqual({
      idnumber: '274169',
      name: 'Rouvan Ihab Khaled Abdou Behiry',
    })
    expect(parseIdentityFromFullnameText('2S273262 Sandy Nagy')).toEqual({
      idnumber: '273262',
      name: 'Sandy Nagy',
    })
  })

  it('keeps plain names without idnumber', () => {
    expect(parseIdentityFromFullnameText('Jane Doe')).toEqual({ name: 'Jane Doe' })
  })
})

describe('displayStudentIdnumber', () => {
  it('strips cohort prefix from a raw idnumber', () => {
    expect(displayStudentIdnumber('2R274169')).toBe('274169')
    expect(displayStudentIdnumber('244279')).toBe('244279')
    expect(displayStudentIdnumber(undefined)).toBeUndefined()
  })
})

describe('scrapeGradingTableRows', () => {
  beforeEach(() => {
    mountGradingTable(`
      <form id="quickgradingform">
        <table class="generaltable gradingtable">
          <tbody>
            <tr>
              <td>
                <input type="checkbox" id="selectuser_41" name="selectedusers" value="41" />
                <input type="hidden" name="grademodified_41" value="0" />
              </td>
              <td class="cell c1">
                <a href="/user/view.php?id=41">
                  <img class="userpicture" src="https://moodle.example/pluginfile.php/1/user/icon/f1" alt="244279 Ahmed Sherif" title="244279 Ahmed Sherif" />
                </a>
                <a href="/user/view.php?id=41">244279 Ahmed Sherif</a>
              </td>
              <td><span class="submissionstatussubmitted">Submitted for grading</span></td>
              <td>
                <input type="text" class="quickgrade" name="quickgrade_41" value="12" />
                / 100.00
              </td>
              <td>
                <textarea class="quickgrade" name="quickgrade_comments_41">Nice work</textarea>
              </td>
              <td>
                <a href="https://moodle.example/pluginfile.php/2/assignsubmission_file/submission_files/9/lab.rar">lab.rar</a>
                <a href="https://moodle.example/pluginfile.php/2/assignsubmission_file/submission_files/9/notes.pdf">notes.pdf</a>
              </td>
            </tr>
            <tr>
              <td>
                <input type="checkbox" id="selectuser_42" name="selectedusers" value="42" />
              </td>
              <td>
                <img class="userpicture" src="https://moodle.example/pluginfile.php/1/user/icon/f2" alt="Mariam" title="Mariam" />
                Mariam
              </td>
              <td></td>
              <td>
                <input type="text" class="quickgrade" name="quickgrade_42" value="" />
                / 100.00
              </td>
              <td>
                <textarea class="quickgrade" name="quickgrade_comments_42"></textarea>
              </td>
              <td>
                <a href="https://moodle.example/pluginfile.php/2/assignsubmission_file/submission_files/10/hw.txt">hw.txt</a>
              </td>
            </tr>
          </tbody>
        </table>
        <input type="submit" name="savequickgrades" value="Save" />
      </form>
    `)
  })

  it('extracts userid, identity, grade, feedback comment, image, and row-scoped files', () => {
    const students = scrapeGradingTableRows(document)
    expect(students).toHaveLength(2)

    expect(students[0]).toMatchObject({
      userid: '41',
      idnumber: '244279',
      name: 'Ahmed Sherif',
      grade: '12',
      gradeMax: '100.00',
      feedbackComment: 'Nice work',
      status: 'Submitted for grading',
      profileImageUrl: `${location.origin}/pluginfile.php/1/user/icon/f1`,
    })
    expect(students[0]?.files.map((f) => f.filename)).toEqual(
      expect.arrayContaining(['lab.rar', 'notes.pdf']),
    )
    expect(students[0]?.files).toHaveLength(2)

    expect(students[1]).toMatchObject({
      userid: '42',
      name: 'Mariam',
      grade: undefined,
      feedbackComment: '',
    })
    expect(students[1]?.files).toEqual([
      expect.objectContaining({ filename: 'hw.txt' }),
    ])
  })

  it('detectRowUserId prefers quickgrade name', () => {
    const row = document.querySelector('tr')!
    expect(detectRowUserId(row)).toBe('41')
  })
})

describe('applyQuickGradeValue / saveQuickGrade', () => {
  beforeEach(() => {
    mountGradingTable(`
      <form id="quickgradingform">
        <table class="gradingtable"><tbody>
          <tr>
            <td><input type="text" class="quickgrade" name="quickgrade_7" value="" /></td>
            <td><textarea class="quickgrade" name="quickgrade_comments_7">old</textarea></td>
          </tr>
        </tbody></table>
        <input type="submit" name="savequickgrades" value="Save" />
      </form>
    `)
  })

  it('writes the grade into quickgrade_<userid>', () => {
    const result = applyQuickGradeValue(document, '7', '88.5')
    expect(result).toEqual({ ok: true })
    const input = document.querySelector('input[name="quickgrade_7"]') as HTMLInputElement
    expect(input.value).toBe('88.5')
  })

  it('writes feedback comment and fires input/change', () => {
    const textarea = findQuickGradeCommentInput(document, '7')!
    const inputSpy = vi.fn()
    const changeSpy = vi.fn()
    textarea.addEventListener('input', inputSpy)
    textarea.addEventListener('change', changeSpy)

    expect(applyQuickGradeComment(document, '7', 'Looks good')).toEqual({ ok: true })
    expect(textarea.value).toBe('Looks good')
    expect(inputSpy).toHaveBeenCalled()
    expect(changeSpy).toHaveBeenCalled()
  })

  it('clicks Moodle save after writing grade only when comment is omitted', () => {
    const save = findQuickGradeSaveControl(document)!
    let clicked = false
    save.addEventListener('click', (event) => {
      event.preventDefault()
      clicked = true
    })
    expect(saveQuickGrade(document, '7', '90')).toEqual({ ok: true })
    expect(clicked).toBe(true)
    expect((document.querySelector('input[name="quickgrade_7"]') as HTMLInputElement).value).toBe(
      '90',
    )
    expect(
      (document.querySelector('textarea[name="quickgrade_comments_7"]') as HTMLTextAreaElement)
        .value,
    ).toBe('old')
  })

  it('writes grade and comment then clicks Save', () => {
    const save = findQuickGradeSaveControl(document)!
    let clicked = false
    save.addEventListener('click', (event) => {
      event.preventDefault()
      clicked = true
    })
    expect(saveQuickGrade(document, '7', '91', 'Revised feedback')).toEqual({ ok: true })
    expect(clicked).toBe(true)
    expect((document.querySelector('input[name="quickgrade_7"]') as HTMLInputElement).value).toBe(
      '91',
    )
    expect(
      (document.querySelector('textarea[name="quickgrade_comments_7"]') as HTMLTextAreaElement)
        .value,
    ).toBe('Revised feedback')
  })

  it('clears comment when empty string is provided', () => {
    expect(saveQuickGrade(document, '7', '92', '')).toEqual({ ok: true })
    expect(
      (document.querySelector('textarea[name="quickgrade_comments_7"]') as HTMLTextAreaElement)
        .value,
    ).toBe('')
  })

  it('errors without mutating grade when non-empty comment and textarea missing', () => {
    const gradeInput = document.querySelector('input[name="quickgrade_7"]') as HTMLInputElement
    gradeInput.value = '5'
    document.querySelector('textarea[name="quickgrade_comments_7"]')?.remove()
    const save = findQuickGradeSaveControl(document)!
    let clicked = false
    save.addEventListener('click', (event) => {
      event.preventDefault()
      clicked = true
    })
    const result = saveQuickGrade(document, '7', '10', 'Please enable comments')
    expect(result).toMatchObject({ ok: false })
    expect(result.ok === false && result.error).toMatch(/Feedback comments/i)
    expect(clicked).toBe(false)
    expect(gradeInput.value).toBe('5')
  })

  it('proceeds grade-only when empty comment and textarea missing', () => {
    document.querySelector('textarea[name="quickgrade_comments_7"]')?.remove()
    const save = findQuickGradeSaveControl(document)!
    let clicked = false
    save.addEventListener('click', (event) => {
      event.preventDefault()
      clicked = true
    })
    expect(saveQuickGrade(document, '7', '10', '')).toEqual({ ok: true })
    expect(clicked).toBe(true)
  })

  it('proceeds grade-only when whitespace-only comment and textarea missing', () => {
    document.querySelector('textarea[name="quickgrade_comments_7"]')?.remove()
    const save = findQuickGradeSaveControl(document)!
    let clicked = false
    save.addEventListener('click', (event) => {
      event.preventDefault()
      clicked = true
    })
    expect(saveQuickGrade(document, '7', '11', '   ')).toEqual({ ok: true })
    expect(clicked).toBe(true)
    expect((document.querySelector('input[name="quickgrade_7"]') as HTMLInputElement).value).toBe(
      '11',
    )
  })

  it('writes raw whitespace comment when textarea exists', () => {
    expect(saveQuickGrade(document, '7', '12', '  ')).toEqual({ ok: true })
    expect(
      (document.querySelector('textarea[name="quickgrade_comments_7"]') as HTMLTextAreaElement)
        .value,
    ).toBe('  ')
  })

  it('errors when quick grade field is missing', () => {
    expect(applyQuickGradeValue(document, '999', '10')).toMatchObject({ ok: false })
  })

  it('rejects empty or non-numeric grades', () => {
    expect(isValidQuickGradeValue('')).toBe(false)
    expect(isValidQuickGradeValue('abc')).toBe(false)
    expect(isValidQuickGradeValue('88.5')).toBe(true)
    expect(applyQuickGradeValue(document, '7', '')).toMatchObject({ ok: false })
  })

  it('errors when Save control is missing', () => {
    document.querySelector('input[name="savequickgrades"]')?.remove()
    expect(saveQuickGrade(document, '7', '10')).toMatchObject({ ok: false })
  })
})

describe('quick grading Continue page', () => {
  it('detects action=quickgradingresult', () => {
    expect(
      isQuickGradingResultPage(
        'https://moodle.example/mod/assign/view.php?id=9&action=quickgradingresult',
      ),
    ).toBe(true)
  })

  it('never treats the live grading table as a result page', () => {
    document.body.innerHTML = `
      <label><input type="checkbox" checked /> Quick grading</label>
      <a href="${location.origin}/mod/assign/view.php?id=9&action=grading">Submissions</a>
      <div class="notifysuccess">The grade changes were saved.</div>
    `
    expect(
      isQuickGradingResultPage(
        `${location.origin}/mod/assign/view.php?id=9&action=grading`,
        document,
      ),
    ).toBe(false)
    expect(clickContinueToGrading(document)).toBe(false)
  })

  it('finds and clicks Continue back to grading on the result page', () => {
    // Simulate result page URL via history so isGradingTablePage() is false.
    window.history.replaceState(
      {},
      '',
      `${location.origin}/mod/assign/view.php?id=9&action=quickgradingresult`,
    )
    document.body.innerHTML = `
      <div class="notifysuccess">The grade changes were saved.</div>
      <div class="continuebutton">
        <a class="btn btn-primary" href="${location.origin}/mod/assign/view.php?id=9&action=grading">Continue</a>
      </div>
    `
    expect(
      isQuickGradingResultPage(
        `${location.origin}/mod/assign/view.php?id=9&action=quickgradingresult`,
        document,
      ),
    ).toBe(true)
    const control = findContinueToGradingControl(document)
    expect(control).toBeTruthy()
    let clicked = false
    control!.addEventListener('click', (event) => {
      event.preventDefault()
      clicked = true
    })
    expect(clickContinueToGrading(document)).toBe(true)
    expect(clicked).toBe(true)
  })
})

describe('neighborPrefetchFiles', () => {
  it('returns primary files for neighbors within radius', () => {
    const students: RosterStudent[] = [
      { userid: '1', name: 'A', files: [{ url: 'https://m/a.pdf', filename: 'a.pdf' }] },
      { userid: '2', name: 'B', files: [{ url: 'https://m/b.pdf', filename: 'b.pdf' }] },
      { userid: '3', name: 'C', files: [{ url: 'https://m/c.pdf', filename: 'c.pdf' }] },
      { userid: '4', name: 'D', files: [{ url: 'https://m/d.pdf', filename: 'd.pdf' }] },
    ]
    expect(neighborPrefetchFiles(students, '2', 1).map((f) => f.filename)).toEqual([
      'a.pdf',
      'c.pdf',
    ])
  })
})

describe('siblingPrefetchFiles', () => {
  const files = [
    { url: 'https://m/primary.pdf', filename: 'primary.pdf' },
    { url: 'https://m/a.pdf', filename: 'a.pdf' },
    { url: 'https://m/b.pdf', filename: 'b.pdf' },
    { url: 'https://m/c.pdf', filename: 'c.pdf' },
    { url: 'https://m/d.pdf', filename: 'd.pdf' },
    { url: 'https://m/e.pdf', filename: 'e.pdf' },
  ]

  it(`excludes the active file and caps at ${MAX_SIBLING_PREFETCH}`, () => {
    expect(
      siblingPrefetchFiles(files, 'https://m/primary.pdf').map((f) => f.filename),
    ).toEqual(['a.pdf', 'b.pdf', 'c.pdf'])
  })

  it('returns all siblings when under the cap', () => {
    expect(
      siblingPrefetchFiles(files.slice(0, 3), 'https://m/primary.pdf').map((f) => f.filename),
    ).toEqual(['a.pdf', 'b.pdf'])
  })
})

describe('aheadPrefetchFiles', () => {
  it('returns all files for the next N students ahead', () => {
    const students: RosterStudent[] = [
      { userid: '1', name: 'A', files: [{ url: 'https://m/a.pdf', filename: 'a.pdf' }] },
      {
        userid: '2',
        name: 'B',
        files: [
          { url: 'https://m/b.pdf', filename: 'b.pdf' },
          { url: 'https://m/b.txt', filename: 'b.txt' },
        ],
      },
      {
        userid: '3',
        name: 'C',
        files: [
          { url: 'https://m/c.pdf', filename: 'c.pdf' },
          { url: 'https://m/shared.txt', filename: 'shared.txt' },
        ],
      },
      { userid: '4', name: 'D', files: [{ url: 'https://m/d.pdf', filename: 'd.pdf' }] },
      {
        userid: '5',
        name: 'E',
        files: [{ url: 'https://m/shared.txt', filename: 'shared.txt' }],
      },
    ]
    expect(aheadPrefetchFiles(students, '1', 2).map((f) => f.filename)).toEqual([
      'b.pdf',
      'b.txt',
      'c.pdf',
      'shared.txt',
    ])
    expect(aheadPrefetchFiles(students, '3', 5).map((f) => f.filename)).toEqual([
      'd.pdf',
      'shared.txt',
    ])
    expect(aheadPrefetchFiles(students, '5', 3)).toEqual([])
  })
})

describe('saveQuickGradesBulk', () => {
  beforeEach(() => {
    mountGradingTable(`
      <form id="quickgradingform">
        <table class="gradingtable"><tbody>
          <tr>
            <td><input type="text" class="quickgrade" name="quickgrade_7" value="5" /></td>
            <td><textarea class="quickgrade" name="quickgrade_comments_7">old7</textarea></td>
          </tr>
          <tr>
            <td><input type="text" class="quickgrade" name="quickgrade_8" value="6" /></td>
            <td><textarea class="quickgrade" name="quickgrade_comments_8">old8</textarea></td>
          </tr>
        </tbody></table>
        <input type="submit" name="savequickgrades" value="Save" />
      </form>
    `)
  })

  it('applies all grades/comments then clicks Save once', () => {
    const save = findQuickGradeSaveControl(document)!
    let clicks = 0
    save.addEventListener('click', (event) => {
      event.preventDefault()
      clicks += 1
    })
    expect(
      saveQuickGradesBulk(document, [
        { userid: '7', grade: '9', comment: 'A' },
        { userid: '8', grade: '8', comment: 'B' },
      ]),
    ).toEqual({ ok: true })
    expect(clicks).toBe(1)
    expect((document.querySelector('input[name="quickgrade_7"]') as HTMLInputElement).value).toBe(
      '9',
    )
    expect((document.querySelector('input[name="quickgrade_8"]') as HTMLInputElement).value).toBe(
      '8',
    )
    expect(
      (document.querySelector('textarea[name="quickgrade_comments_7"]') as HTMLTextAreaElement)
        .value,
    ).toBe('A')
    expect(
      (document.querySelector('textarea[name="quickgrade_comments_8"]') as HTMLTextAreaElement)
        .value,
    ).toBe('B')
  })

  it('fails closed without mutating when any item is invalid', () => {
    const g7 = document.querySelector('input[name="quickgrade_7"]') as HTMLInputElement
    const g8 = document.querySelector('input[name="quickgrade_8"]') as HTMLInputElement
    g7.value = '5'
    g8.value = '6'
    const save = findQuickGradeSaveControl(document)!
    let clicked = false
    save.addEventListener('click', (event) => {
      event.preventDefault()
      clicked = true
    })
    const result = saveQuickGradesBulk(document, [
      { userid: '7', grade: '9' },
      { userid: '999', grade: '1' },
    ])
    expect(result).toMatchObject({ ok: false })
    expect(clicked).toBe(false)
    expect(g7.value).toBe('5')
    expect(g8.value).toBe('6')
  })

  it('fails closed without mutating when a grade field is disabled', () => {
    const g7 = document.querySelector('input[name="quickgrade_7"]') as HTMLInputElement
    const g8 = document.querySelector('input[name="quickgrade_8"]') as HTMLInputElement
    g7.value = '5'
    g8.value = '6'
    g8.disabled = true
    const save = findQuickGradeSaveControl(document)!
    let clicked = false
    save.addEventListener('click', (event) => {
      event.preventDefault()
      clicked = true
    })
    const result = saveQuickGradesBulk(document, [
      { userid: '7', grade: '9' },
      { userid: '8', grade: '8' },
    ])
    expect(result).toMatchObject({ ok: false })
    expect(clicked).toBe(false)
    expect(g7.value).toBe('5')
    expect(g8.value).toBe('6')
  })
})
