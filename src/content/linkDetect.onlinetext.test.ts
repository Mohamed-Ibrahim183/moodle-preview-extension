import { afterEach, describe, expect, it } from 'vitest'
import { ONLINE_TEXT_FILENAME, onlineTextUrl } from '../lib/mime'
import { detectOnlineTextSubmissions, detectSubmissionLinks } from './linkDetect'

const PAGE = 'https://host.example/moodle/mod/assign/view.php?id=5&action=grading'

function onlineTextBoxes(sid: string, summary: string, full: string): string {
  return `
    <div class="boxaligncenter plugincontentsummary summary_assignsubmission_onlinetext_${sid}">
      <a class="expandsummaryicon expand_assignsubmission_onlinetext_${sid}" href="#"><i class="icon"></i></a>${summary}
    </div>
    <div class="boxaligncenter hidefull full_assignsubmission_onlinetext_${sid}">
      <a class="expandsummaryicon contract_assignsubmission_onlinetext_${sid}" href="#">x</a>
      <div class="no-overflow">${full}</div>
    </div>`
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('detectOnlineTextSubmissions', () => {
  it('returns one entry per sid anchored on the summary box', () => {
    document.body.innerHTML = onlineTextBoxes('123', 'Student text…', '<p>Full text</p>')
    const found = detectOnlineTextSubmissions(document, PAGE)
    expect(found).toHaveLength(1)
    expect(found[0]!.filename).toBe(ONLINE_TEXT_FILENAME)
    expect(found[0]!.url).toBe(onlineTextUrl(PAGE, '5', '123'))
    expect(new URL(found[0]!.url).pathname).toBe('/moodle/mod/assign/view.php')
    expect(found[0]!.anchor.classList.contains('summary_assignsubmission_onlinetext_123')).toBe(true)
  })

  it('handles multiple sids (e.g. grading table rows)', () => {
    document.body.innerHTML =
      onlineTextBoxes('1', 'A', '<p>A full</p>') + onlineTextBoxes('2', 'B', '<p>B full</p>')
    const sids = detectOnlineTextSubmissions(document, PAGE).map((d) =>
      new URL(d.url).searchParams.get('sid'),
    )
    expect(sids).toEqual(['1', '2'])
  })

  it('skips empty boxes that contain only the expand icon', () => {
    document.body.innerHTML = onlineTextBoxes('7', '', '')
    expect(detectOnlineTextSubmissions(document, PAGE)).toEqual([])
  })

  it('detects a summary-only box with text', () => {
    document.body.innerHTML = `<div class="summary_assignsubmission_onlinetext_8">Short answer</div>`
    expect(detectOnlineTextSubmissions(document, PAGE)).toHaveLength(1)
  })

  it('detects an image-only online text', () => {
    document.body.innerHTML = onlineTextBoxes('11', '', '<p><img src="https://host.example/pluginfile.php/1/x.png"></p>')
    expect(detectOnlineTextSubmissions(document, PAGE)).toHaveLength(1)
  })

  it('returns nothing when the page URL has no cmid', () => {
    document.body.innerHTML = onlineTextBoxes('123', 'Text', '<p>Text</p>')
    expect(detectOnlineTextSubmissions(document, 'https://host.example/mod/assign/view.php')).toEqual([])
  })

  it('ignores feedback comment boxes', () => {
    document.body.innerHTML = `
      <div class="boxaligncenter plugincontentsummary summary_assignfeedback_comments_9">Good job</div>
      <div class="boxaligncenter hidefull full_assignfeedback_comments_9"><p>Good job</p></div>`
    expect(detectOnlineTextSubmissions(document, PAGE)).toEqual([])
  })
})

describe('detectSubmissionLinks includes online text', () => {
  const originalHref = location.href

  afterEach(() => {
    history.replaceState(null, '', originalHref)
  })

  it('returns files plus one online text entry for the current page', () => {
    history.replaceState(null, '', '/mod/assign/view.php?id=5&action=grader&userid=3')
    document.body.innerHTML = `
      <a href="${location.origin}/pluginfile.php/2/assignsubmission_file/submission_files/9/a.pdf">a.pdf</a>
      ${onlineTextBoxes('44', 'Essay…', '<p>Essay body</p>')}`
    const links = detectSubmissionLinks(document)
    expect(links.map((l) => l.filename)).toEqual(['a.pdf', ONLINE_TEXT_FILENAME])
    const online = links[1]!
    expect(new URL(online.url).searchParams.get('sid')).toBe('44')
    expect(new URL(online.url).searchParams.get('id')).toBe('5')
    expect(new URL(online.url).origin).toBe(location.origin)
  })
})
