import DOMPurify from 'dompurify'
import mammoth from 'mammoth'

export async function renderDocxPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
): Promise<() => void> {
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')

  const arrayBuffer = await blob.arrayBuffer()
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')

  const result = await mammoth.convertToHtml({ arrayBuffer })
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')

  const clean = DOMPurify.sanitize(result.value, {
    USE_PROFILES: { html: true },
    ADD_DATA_URI_TAGS: ['img'],
    ADD_ATTR: ['target'],
  })

  const meta = document.createElement('p')
  meta.className = 'msp-muted'
  meta.textContent = `${filename} · Word preview (approximate layout)`

  const article = document.createElement('article')
  article.className = 'msp-docx'
  article.innerHTML = clean

  container.replaceChildren(meta, article)

  if (result.messages.length > 0) {
    const notes = document.createElement('p')
    notes.className = 'msp-muted'
    notes.textContent = result.messages
      .slice(0, 3)
      .map((message) => message.message)
      .join(' · ')
    container.appendChild(notes)
  }

  return () => undefined
}
