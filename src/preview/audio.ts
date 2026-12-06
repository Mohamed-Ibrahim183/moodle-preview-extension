export function renderAudioPreview(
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
  wrap.className = 'msp-audio'

  const meta = document.createElement('p')
  meta.className = 'msp-muted'
  meta.textContent = filename

  const audio = document.createElement('audio')
  audio.controls = true
  audio.preload = 'metadata'
  const objectUrl = URL.createObjectURL(blob)
  audio.src = objectUrl

  let revoked = false
  const revoke = (): void => {
    if (revoked) return
    URL.revokeObjectURL(objectUrl)
    revoked = true
  }

  audio.addEventListener('error', () => {
    wrap.replaceChildren()
    const error = document.createElement('div')
    error.className = 'msp-error'
    error.textContent =
      'Could not play this audio in-panel (codec may be unsupported). Use Open to view the Moodle file.'
    wrap.appendChild(error)
    revoke()
  })

  wrap.append(meta, audio)
  container.appendChild(wrap)

  if (signal?.aborted) {
    revoke()
    throw new DOMException('Preview aborted', 'AbortError')
  }

  const onAbort = (): void => {
    audio.pause()
    revoke()
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  return {
    cleanup: () => {
      signal?.removeEventListener('abort', onAbort)
      audio.pause()
      revoke()
    },
  }
}
