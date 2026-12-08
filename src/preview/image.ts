export interface ImagePreviewControls {
  zoomIn: () => void
  zoomOut: () => void
  reset: () => void
  fit: () => void
  getScale: () => number
}

export function renderImagePreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
): { cleanup: () => void; controls: ImagePreviewControls } {
  container.replaceChildren()

  const wrap = document.createElement('div')
  wrap.className = 'msp-image-wrap'
  wrap.tabIndex = 0

  const img = document.createElement('img')
  const objectUrl = URL.createObjectURL(blob)
  img.src = objectUrl
  img.alt = filename
  img.className = 'msp-image'
  img.draggable = false

  let scale = 1
  let mode: 'fit' | 'manual' = 'fit'
  let revoked = false

  const applyTransform = (): void => {
    if (mode === 'fit') {
      // Contain inside the preview pane — never stretch aspect ratio.
      img.style.transform = 'none'
      img.style.maxWidth = '100%'
      img.style.maxHeight = '100%'
      img.style.width = 'auto'
      img.style.height = 'auto'
      img.style.objectFit = 'contain'
      return
    }
    img.style.transform = `scale(${scale})`
    img.style.maxWidth = 'none'
    img.style.maxHeight = 'none'
    img.style.width = `${img.naturalWidth}px`
    img.style.height = 'auto'
    img.style.objectFit = 'contain'
  }

  img.addEventListener('load', () => {
    applyTransform()
  })

  img.addEventListener('error', () => {
    wrap.replaceChildren()
    const error = document.createElement('div')
    error.className = 'msp-error'
    error.textContent =
      'Could not render this image. Try Preview again, or use Open to view the Moodle file.'
    wrap.appendChild(error)
  })

  const controls: ImagePreviewControls = {
    zoomIn: () => {
      mode = 'manual'
      scale = Math.min(6, scale * 1.2)
      applyTransform()
    },
    zoomOut: () => {
      mode = 'manual'
      scale = Math.max(0.2, scale / 1.2)
      applyTransform()
    },
    reset: () => {
      mode = 'manual'
      scale = 1
      applyTransform()
    },
    fit: () => {
      mode = 'fit'
      scale = 1
      applyTransform()
    },
    getScale: () => scale,
  }

  wrap.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      if (event.deltaY < 0) controls.zoomIn()
      else controls.zoomOut()
    },
    { passive: false },
  )

  wrap.appendChild(img)
  container.appendChild(wrap)

  return {
    cleanup: () => {
      if (!revoked) {
        URL.revokeObjectURL(objectUrl)
        revoked = true
      }
    },
    controls,
  }
}
