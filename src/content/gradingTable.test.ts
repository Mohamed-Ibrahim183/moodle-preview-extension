import { beforeEach, describe, expect, it } from 'vitest'
import {
  applyQuickGradeValue,
  clickContinueToGrading,
  detectRowUserId,
  findContinueToGradingControl,
  findQuickGradeSaveControl,
  isGradingTablePage,
  isQuickGradingResultPage,
  isValidQuickGradeValue,
  neighborPrefetchFiles,
  parseIdentityFromFullnameText,
  saveQuickGrade,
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

  it('keeps plain names without idnumber', () => {
    expect(parseIdentityFromFullnameText('Jane Doe')).toEqual({ name: 'Jane Doe' })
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
                <a href="https://moodle.example/pluginfile.php/2/assignsubmission_file/submission_files/10/hw.txt">hw.txt</a>
              </td>
            </tr>
          </tbody>
        </table>
        <input type="submit" name="savequickgrades" value="Save" />
      </form>
    `)
  })

  it('extracts userid, identity, grade, image, and row-scoped files', () => {
    const students = scrapeGradingTableRows(document)
    expect(students).toHaveLength(2)

    expect(students[0]).toMatchObject({
      userid: '41',
      idnumber: '244279',
      name: 'Ahmed Sherif',
      grade: '12',
      gradeMax: '100.00',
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

  it('clicks Moodle save after writing', () => {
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
