/** Non-overlapping match start offsets for find-in-file. */
export function findMatchOffsets(
  text: string,
  query: string,
  caseSensitive = false,
): number[] {
  if (!query) return []
  const hay = caseSensitive ? text : text.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  if (!needle) return []

  const offsets: number[] = []
  let from = 0
  while (from <= hay.length - needle.length) {
    const index = hay.indexOf(needle, from)
    if (index === -1) break
    offsets.push(index)
    from = index + needle.length
  }
  return offsets
}

/** 0-based line index for a character offset (newline-separated). */
export function lineIndexAtOffset(text: string, offset: number): number {
  const clamped = Math.max(0, Math.min(offset, text.length))
  let line = 0
  for (let i = 0; i < clamped; i++) {
    if (text.charCodeAt(i) === 10) line++
  }
  return line
}

/** Number of display lines for a text body (at least 1). */
export function countLines(text: string): number {
  if (text.length === 0) return 1
  return text.split('\n').length
}

/**
 * Build a DOM Range covering [start, end) within root's text nodes.
 * Returns null if the offsets fall outside available text.
 */
export function rangeFromTextOffsets(
  root: Node,
  start: number,
  end: number,
): Range | null {
  if (end < start) return null

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let pos = 0
  let startNode: Text | null = null
  let startOffset = 0
  let endNode: Text | null = null
  let endOffset = 0

  let node = walker.nextNode() as Text | null
  while (node) {
    const len = node.data.length
    if (!startNode && pos + len >= start) {
      startNode = node
      startOffset = start - pos
    }
    if (pos + len >= end) {
      endNode = node
      endOffset = end - pos
      break
    }
    pos += len
    node = walker.nextNode() as Text | null
  }

  if (!startNode || !endNode) return null

  const range = document.createRange()
  range.setStart(startNode, startOffset)
  range.setEnd(endNode, endOffset)
  return range
}

const FIND_HIGHLIGHT_NAME = 'msp-find'

export function clearFindHighlight(): void {
  const highlights = CSS.highlights
  highlights?.delete(FIND_HIGHLIGHT_NAME)
}

/** Highlight [start, end) in root via CSS Highlight API, or Selection fallback. */
export function applyFindHighlight(
  root: Node,
  start: number,
  end: number,
): void {
  clearFindHighlight()
  const range = rangeFromTextOffsets(root, start, end)
  if (!range) return

  if (typeof Highlight !== 'undefined' && CSS.highlights) {
    CSS.highlights.set(FIND_HIGHLIGHT_NAME, new Highlight(range))
    return
  }

  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}
