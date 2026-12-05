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

export function detectStudentKeyFromPage(
  href: string = typeof location !== 'undefined' ? location.href : '',
  doc: ParentNode | Document | null = typeof document !== 'undefined' ? document : null,
): string {
  try {
    const userid = new URL(href).searchParams.get('userid')
    if (userid) return `user:${userid}`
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
  return `dom:${String(heading).trim().slice(0, 80)}:${pathname}`
}
