const MAX_CHARS = 400_000

export async function renderTextPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
): Promise<() => void> {
  container.replaceChildren()

  let text = await blob.text()
  let truncated = false
  if (text.length > MAX_CHARS) {
    text = text.slice(0, MAX_CHARS)
    truncated = true
  }

  const meta = document.createElement('p')
  meta.className = 'msp-muted'
  meta.textContent = truncated
    ? `${filename} · text preview truncated to ${MAX_CHARS.toLocaleString()} characters`
    : `${filename} · text preview`

  const pre = document.createElement('pre')
  pre.className = 'msp-text'
  pre.textContent = text

  container.append(meta, pre)
  return () => undefined
}
