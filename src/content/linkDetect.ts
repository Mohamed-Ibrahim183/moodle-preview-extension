import { filenameFromUrl, isLikelyPreviewableFilename } from '../lib/mime'

export interface DetectedLink {
  anchor: HTMLAnchorElement
  url: string
  filename: string
}

const PLUGINFILE_HINT = /pluginfile\.php/i
const FILE_AREA_HINT =
  /submission_files|introattachment|area=submission|mod_assign\/submission/i

export function isSubmissionFileHref(href: string): boolean {
  if (!href || href.startsWith('javascript:') || href.startsWith('#')) return false
  try {
    const url = new URL(href, location.href)
    if (url.origin !== location.origin) return false
    const haystack = `${url.pathname}${url.search}`
    return PLUGINFILE_HINT.test(haystack) || FILE_AREA_HINT.test(haystack)
  } catch {
    return false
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
