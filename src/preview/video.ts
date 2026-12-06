export function renderVideoPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
): { cleanup: () => void } {
  if (signal?.aborted) {
    throw new DOMException('Preview aborted', 'AbortError')
  }

  container.replaceChildren()

  const wrap = document.createElement('div')
  wrap.className = 'msp-video'

  const meta = document.createElement('p')
  meta.className = 'msp-muted'
  meta.textContent = filename

  const video = document.createElement('video')
  video.controls = true
  video.playsInline = true
  video.preload = 'metadata'
  const objectUrl = URL.createObjectURL(blob)
  video.src = objectUrl

  let revoked = false
  const revoke = (): void => {
    if (revoked) return
    URL.revokeObjectURL(objectUrl)
    revoked = true
  }

  video.addEventListener('error', () => {
    wrap.replaceChildren()
    const error = document.createElement('div')
    error.className = 'msp-error'
    error.textContent =
      'Could not play this video in-panel (codec may be unsupported). Use Open to view the Moodle file.'
    wrap.appendChild(error)
    revoke()
  })

  wrap.append(meta, video)
  container.appendChild(wrap)

  if (signal?.aborted) {
    revoke()
    throw new DOMException('Preview aborted', 'AbortError')
  }

  const onAbort = (): void => {
    video.pause()
    revoke()
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  return {
    cleanup: () => {
      signal?.removeEventListener('abort', onAbort)
      video.pause()
      revoke()
    },
  }
}
