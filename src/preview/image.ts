export function renderImagePreview(container: HTMLElement, blob: Blob, filename: string): () => void {
  container.replaceChildren()

  const wrap = document.createElement('div')
  wrap.className = 'msp-image-wrap'

  const img = document.createElement('img')
  const objectUrl = URL.createObjectURL(blob)
  img.src = objectUrl
  img.alt = filename
  img.className = 'msp-image'

  wrap.appendChild(img)
  container.appendChild(wrap)

  return () => {
    URL.revokeObjectURL(objectUrl)
  }
}
