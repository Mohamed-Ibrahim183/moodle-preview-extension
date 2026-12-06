/** Extract Moodle assign cmid from a grading page URL when present. */
export function detectCmid(href: string = typeof location !== 'undefined' ? location.href : ''): string | undefined {
  try {
    const url = new URL(href)
    const cmid = url.searchParams.get('cmid') || url.searchParams.get('id')
    if (cmid && /^\d+$/.test(cmid) && /mod\/assign/i.test(url.pathname)) {
      return cmid
    }
    // Some grader URLs use id= for the assign instance.
    if (cmid && /^\d+$/.test(cmid) && /mod\/assign\/view\.php/i.test(url.pathname)) {
      return cmid
    }
    return cmid && /^\d+$/.test(cmid) ? cmid : undefined
  } catch {
    return undefined
  }
}

/** Extract Moodle userid query param when present. */
export function detectUserIdFromHref(
  href: string = typeof location !== 'undefined' ? location.href : '',
): string | undefined {
  try {
    const userid = new URL(href).searchParams.get('userid')
    if (userid && /^\d+$/.test(userid)) return userid
    return undefined
  } catch {
    return undefined
  }
}

/**
 * Best-effort human-readable student name from Moodle grading DOM.
 * Returns undefined when nothing useful is found.
 */
export function detectStudentLabelFromPage(
  href: string = typeof location !== 'undefined' ? location.href : '',
  doc: ParentNode | Document | null = typeof document !== 'undefined' ? document : null,
): string | undefined {
  void href
  if (!doc || !('querySelector' in doc)) return undefined

  const fromPicture =
    cleanStudentLabel(doc.querySelector('.userpicture')?.getAttribute('title')) ||
    cleanStudentLabel(doc.querySelector('.userpicture')?.getAttribute('alt')) ||
    cleanStudentLabel(
      doc.querySelector('.tertiary-navigation .userpicture')?.getAttribute('title'),
    ) ||
    cleanStudentLabel(
      doc.querySelector('.tertiary-navigation .userpicture')?.getAttribute('alt'),
    )
  if (fromPicture) return fromPicture

  const fullnameSelectors = [
    '[data-region="user-info"] .fullname',
    '.usersubmissionheader .fullname',
    '.assignment-grader .fullname',
    'select[name="userid"] option:checked',
    'select[name="userid"] option[selected]',
  ]
  for (const selector of fullnameSelectors) {
    const label = cleanStudentLabel(doc.querySelector(selector)?.textContent)
    if (label) return label
  }

  const heading = cleanStudentLabel(
    doc.querySelector('.page-header-headings h1')?.textContent ||
      doc.querySelector('.page-header-headings h2')?.textContent ||
      doc.querySelector('h1')?.textContent,
  )
  if (heading) return heading

  return undefined
}

export function detectStudentKeyFromPage(
  href: string = typeof location !== 'undefined' ? location.href : '',
  doc: ParentNode | Document | null = typeof document !== 'undefined' ? document : null,
): string {
  try {
    const userid = new URL(href).searchParams.get('userid')
    if (userid && /^\d+$/.test(userid)) return `user:${userid}`
  } catch {
    // ignore
  }
  if (!doc || !('querySelector' in doc)) return `path:${href}`
  const heading =
    doc.querySelector('.userpicture')?.getAttribute('title') ||
    doc.querySelector('.tertiary-navigation .userpicture')?.getAttribute('alt') ||
    doc.querySelector('.page-header-headings h1, h2')?.textContent ||
    ''
  let pathname = '/'
  try {
    pathname = new URL(href).pathname
  } catch {
    // ignore
  }
  const cmid = detectCmid(href)
  const label = String(heading).trim().slice(0, 80) || 'unknown'
  return `dom:${label}:${pathname}:${cmid || 'none'}`
}

function cleanStudentLabel(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  let text = raw.replace(/\s+/g, ' ').trim()
  if (!text) return undefined

  // Strip common Moodle chrome / grading prefixes.
  text = text
    .replace(/^(grading|grade|marking)\s*[:\-–—]\s*/i, '')
    .replace(/^(grading|grade|marking)\s+/i, '')
    .trim()

  // Drop tiny noise / placeholders.
  if (!text || text.length < 2) return undefined
  if (/^(user|student|participant)$/i.test(text)) return undefined

  return text.slice(0, 120)
}
