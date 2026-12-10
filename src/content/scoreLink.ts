import { detectPreviewKindForFile, extensionOf } from '../lib/mime'
import type { AssignmentPref, PreviewKind } from '../lib/types'
import { submissionLinkPriority } from './linkDetect'

export interface ScoreableLink {
  url: string
  filename: string
}

const README_LIKE = /^(readme|license|changelog|notes?|todo)(\.|$)/i

export function kindScore(kind: PreviewKind): number {
  switch (kind) {
    case 'pdf':
      return 50
    case 'docx':
      return 45
    case 'pptx':
      return 42
    case 'xlsx':
      return 40
    case 'image':
      return 35
    case 'video':
      return 34
    case 'audio':
      return 32
    case 'csv':
      return 30
    case 'sb3':
      return 29
    case 'archive':
      return 28
    case 'ipynb':
      return 27
    case 'onlinetext':
      return 26
    case 'text':
      return 25
    case 'unsupported':
      return 0
    default: {
      const _exhaustive: never = kind
      return Number(_exhaustive)
    }
  }
}

export function scoreLink(
  link: ScoreableLink,
  pref?: AssignmentPref,
): number {
  const areaBoost = submissionLinkPriority(link.url)
  const kind = detectPreviewKindForFile(link)
  let score = areaBoost + kindScore(kind)

  const base = link.filename.split(/[/\\]/).pop() ?? link.filename
  if (README_LIKE.test(base)) score -= 20

  const ext = extensionOf(link.filename)
  if (pref?.skipText && kind === 'text') score -= 40
  if (pref?.preferredKind && kind === pref.preferredKind) {
    // Online text sits below the file area; it needs a larger boost to beat a PDF.
    score += kind === 'onlinetext' ? 60 : 25
  }
  if (ext === 'txt' && !pref?.preferredKind) score -= 5

  return score
}

export function rankSubmissionLinks<T extends ScoreableLink>(
  links: T[],
  pref?: AssignmentPref,
): T[] {
  return [...links].sort((a, b) => scoreLink(b, pref) - scoreLink(a, pref))
}

export function pickPrimarySubmission<T extends ScoreableLink>(
  links: T[],
  pref?: AssignmentPref,
): T | null {
  if (links.length === 0) return null
  return rankSubmissionLinks(links, pref)[0] ?? null
}
