import { looksLikePdf } from '../lib/mime'

export async function renderPdfPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
): Promise<() => void> {
  container.replaceChildren()

  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (!looksLikePdf(bytes)) {
    const error = document.createElement('div')
    error.className = 'msp-error'
    error.textContent =
      'File is not a valid PDF (missing %PDF- header). It may be mislabeled HTML or another format.'
    container.appendChild(error)
    return () => undefined
  }

  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const safeBlob = new Blob([copy], { type: 'application/pdf' })
  const objectUrl = URL.createObjectURL(safeBlob)

  // embed + verified PDF bytes avoids treating mislabeled HTML as a navigable document.
  const embed = document.createElement('embed')
  embed.className = 'msp-pdf'
  embed.type = 'application/pdf'
  embed.title = filename
  embed.src = objectUrl

  container.appendChild(embed)

  return () => {
    URL.revokeObjectURL(objectUrl)
  }
}
