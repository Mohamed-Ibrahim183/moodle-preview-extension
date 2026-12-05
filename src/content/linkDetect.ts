import { filenameFromUrl, isLikelyPreviewableFilename } from '../lib/mime'

export interface DetectedLink {
  anchor: HTMLAnchorElement
  url: string
  filename: string
}

const PLUGINFILE_HINT = /pluginfile\.php/i
const FILE_AREA_HINT =
  /submission_files|introattachment|area=submission|mod_assign\/submission|assignsubmission_file|assignfeedback_file/i
const NON_SUBMISSION_PLUGINFILE =
  /\/user\/(?:icon|draftfile)|\/profile\/|\/coursecat\/|\/course\/overviewfiles|\/theme\//i

export function isSubmissionFileHref(href: string): boolean {
  if (!href || href.startsWith('javascript:') || href.startsWith('#')) return false
  try {
    const url = new URL(href, location.href)
    if (url.origin !== location.origin) return false
    const haystack = `${url.pathname}${url.search}`
    if (NON_SUBMISSION_PLUGINFILE.test(haystack)) return false
    return PLUGINFILE_HINT.test(haystack) || FILE_AREA_HINT.test(haystack)
  } catch {
    return false
  }
}

/** Higher = more likely to be the student submission the grader wants. */
export function submissionLinkPriority(href: string): number {
  try {
    const url = new URL(href, location.href)
    const haystack = `${url.pathname}${url.search}`
    if (/assignsubmission_file|submission_files/i.test(haystack)) return 100
    if (/assignfeedback_file/i.test(haystack)) return 40
    if (/introattachment/i.test(haystack)) return 20
    if (PLUGINFILE_HINT.test(haystack)) return 10
    return 0
  } catch {
    return 0
  }
}

export function detectSubmissionLinks(root: ParentNode = document): DetectedLink[] {
  const anchors = Array.from(root.querySelectorAll('a[href]')) as HTMLAnchorElement[]
  const seen = new Set<string>()
  const results: DetectedLink[] = []

  for (const anchor of anchors) {
    const href = anchor.href
    if (!isSubmissionFileHref(href)) continue

    const filename =
      anchor.getAttribute('download')?.trim() ||
      cleanLinkText(anchor.textContent) ||
      filenameFromUrl(href)

    const haystack = href
    const isPluginFile = PLUGINFILE_HINT.test(haystack)
    const looksNamed = filename.includes('.')

    if (looksNamed && !isLikelyPreviewableFilename(filename) && !isPluginFile) {
      continue
    }

    // Skip obvious assign navigation pages (view/edit) even if path matched loosely
    if (/mod\/assign\/(?:view|edit|grader)\.php/i.test(href) && !isPluginFile) {
      continue
    }

    const key = `${href}::${filename}`
    if (seen.has(key)) continue
    seen.add(key)

    results.push({ anchor, url: href, filename })
  }

  return results
}

function cleanLinkText(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim()
}
