/** Detect a one-line http(s) link submission and format markdown links. */

export function parseLinkSubmission(text: string): { url: string } | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  const lines = trimmed.split(/\r?\n/)
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') {
    lines.pop()
  }

  if (lines.length !== 1) return null

  const line = lines[0]!.trim()
  if (!line) return null

  let parsed: URL
  try {
    parsed = new URL(line)
  } catch {
    return null
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null
  }

  return { url: line }
}

export function toMarkdownLink(url: string, filename?: string): string {
  const label = filename && filename.trim() ? filename.trim() : url
  return `[${label}](${url})`
}
