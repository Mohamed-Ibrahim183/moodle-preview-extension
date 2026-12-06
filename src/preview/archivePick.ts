import { kindScore } from '../content/scoreLink'
import {
  MAX_ARCHIVE_MEMBER_BYTES,
  type ArchiveEntryMeta,
  type ArchiveTreeNode,
} from './archiveTree'

const README_LIKE = /^(readme|license|changelog|notes?|todo)(\.|$)/i

function basename(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path
}

function isTooLarge(entry: ArchiveEntryMeta): boolean {
  return entry.size != null && entry.size > MAX_ARCHIVE_MEMBER_BYTES
}

/** Score archive members by kind + filename only (no Moodle URL heuristics). */
export function scoreArchiveMember(entry: ArchiveEntryMeta): number {
  let score = kindScore(entry.kind)
  if (README_LIKE.test(basename(entry.path))) score -= 20
  return score
}

/** Flatten file metas from a rendered archive tree. */
export function listArchiveFileEntries(tree: ArchiveTreeNode[]): ArchiveEntryMeta[] {
  const out: ArchiveEntryMeta[] = []
  const walk = (nodes: ArchiveTreeNode[]): void => {
    for (const node of nodes) {
      if (node.type === 'file' && node.meta) out.push(node.meta)
      else if (node.children) walk(node.children)
    }
  }
  walk(tree)
  return out
}

/**
 * Pick the highest-scoring supported archive member for auto-open.
 * Skips unsafe / oversized / unsupported / nested-archive entries so
 * auto-open cannot recurse into nested ZIPs.
 */
export function pickBestArchiveEntry(entries: ArchiveEntryMeta[]): ArchiveEntryMeta | null {
  const pool = entries.filter(
    (entry) =>
      !entry.unsafePath &&
      !isTooLarge(entry) &&
      !entry.nestedArchive &&
      entry.kind !== 'unsupported',
  )
  if (pool.length === 0) return null

  let best: ArchiveEntryMeta | null = null
  let bestScore = Number.NEGATIVE_INFINITY
  for (const entry of pool) {
    const score = scoreArchiveMember(entry)
    if (score > bestScore) {
      best = entry
      bestScore = score
    }
  }
  return best
}
