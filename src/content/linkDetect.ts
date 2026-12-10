import { detectCmid } from '../lib/moodleContext'
import {
  ONLINE_TEXT_FILENAME,
  filenameFromUrl,
  isLikelyPreviewableFilename,
  isOnlineTextUrl,
  onlineTextUrl,
} from '../lib/mime'

export interface DetectedLink {
  /** File anchor, or the online text summary box (no anchor exists for those). */
  anchor: HTMLElement
  url: string
  filename: string
}

const ONLINE_TEXT_BOX_CLASS = /(?:^|\s)(summary|full)_assignsubmission_onlinetext_(\d+)(?:\s|$)/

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
    if (isOnlineTextUrl(url.href)) return 90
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

  results.push(...detectOnlineTextSubmissions(root))
  return results
}

/**
 * Moodle renders each online text submission as
 * `.summary_assignsubmission_onlinetext_<sid>` (+ a hidden `.full_…_<sid>` box).
 * The full text is served at view.php?action=viewpluginassignsubmission&plugin=onlinetext.
 */
export function detectOnlineTextSubmissions(
  root: ParentNode = document,
  pageHref: string = location.href,
): DetectedLink[] {
  const cmid = detectCmid(pageHref)
  if (!cmid) return []

  const boxes = Array.from(
    root.querySelectorAll(
      '[class*="summary_assignsubmission_onlinetext_"], [class*="full_assignsubmission_onlinetext_"]',
    ),
  ) as HTMLElement[]
  const bySid = new Map<string, { summary?: HTMLElement; full?: HTMLElement }>()
  for (const box of boxes) {
    const match = ONLINE_TEXT_BOX_CLASS.exec(box.className)
    if (!match?.[1] || !match[2]) continue
    const entry = bySid.get(match[2]) ?? {}
    if (match[1] === 'summary') entry.summary ??= box
    else entry.full ??= box
    bySid.set(match[2], entry)
  }

  const results: DetectedLink[] = []
  for (const [sid, { summary, full }] of bySid) {
    if (!hasOnlineTextContent(full ?? summary)) continue
    const anchor = summary ?? full
    if (!anchor) continue
    results.push({
      anchor,
      url: onlineTextUrl(pageHref, cmid, sid),
      filename: ONLINE_TEXT_FILENAME,
    })
  }
  return results
}

function hasOnlineTextContent(box: HTMLElement | undefined): boolean {
  if (!box) return false
  const clone = box.cloneNode(true) as HTMLElement
  for (const icon of Array.from(clone.querySelectorAll('.expandsummaryicon, noscript'))) {
    icon.remove()
  }
  if (cleanLinkText(clone.textContent)) return true
  return Boolean(clone.querySelector('img, video, audio, iframe, a[href]'))
}

function cleanLinkText(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim()
}
