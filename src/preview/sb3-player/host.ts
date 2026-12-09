import {
  createControlMessage,
  createLoadProjectMessage,
  isSb3PlayerMessage,
  type Sb3PlayerSandboxToHost,
} from './protocol'

export interface Sb3StageControls {
  root: HTMLElement
  setStatus: (text: string, tone?: 'ok' | 'bad') => void
  greenFlag: () => void
  stop: () => void
  dispose: () => void
}

function resolveSandboxUrl(): string {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime?.getURL) return ''
    return chrome.runtime.getURL('sb3-player/sandbox.html')
  } catch {
    return ''
  }
}

/**
 * Mount an MV3 sandboxed Scratch stage iframe and load the local .sb3 bytes.
 * Keeps a copy of the project buffer so Green flag / restart can reload if needed.
 */
export function mountSb3Stage(
  host: HTMLElement,
  projectBlob: Blob,
  options?: { signal?: AbortSignal },
): Sb3StageControls {
  const signal = options?.signal
  let disposed = false
  let projectBuffer: ArrayBuffer | null = null
  let iframeReady = false
  let pendingLoad = false

  const root = document.createElement('div')
  root.className = 'msp-sb3-stage'

  const toolbar = document.createElement('div')
  toolbar.className = 'msp-sb3-stage-toolbar'

  const greenBtn = document.createElement('button')
  greenBtn.type = 'button'
  greenBtn.className = 'msp-icon-btn'
  greenBtn.textContent = 'Green flag'
  greenBtn.title = 'Start / restart the project'

  const stopBtn = document.createElement('button')
  stopBtn.type = 'button'
  stopBtn.className = 'msp-icon-btn'
  stopBtn.textContent = 'Stop'
  stopBtn.title = 'Stop all scripts'

  const status = document.createElement('span')
  status.className = 'msp-muted msp-sb3-stage-status'
  status.textContent = 'Starting Scratch stage…'

  toolbar.append(greenBtn, stopBtn, status)

  const frame = document.createElement('iframe')
  frame.className = 'msp-sb3-stage-frame'
  frame.title = 'Scratch stage'
  frame.setAttribute('allow', 'autoplay')

  root.append(toolbar, frame)
  host.appendChild(root)

  const setStatus = (text: string, tone: 'ok' | 'bad' = 'ok'): void => {
    status.textContent = text
    status.dataset.tone = tone === 'bad' ? 'bad' : ''
  }

  const sandboxUrl = resolveSandboxUrl()
  if (!sandboxUrl) {
    setStatus('Scratch stage unavailable in this context', 'bad')
    const disposeEarly = (): void => {
      if (disposed) return
      disposed = true
      root.remove()
    }
    return {
      root,
      setStatus,
      greenFlag: () => undefined,
      stop: () => undefined,
      dispose: disposeEarly,
    }
  }

  // Manifest sandbox page (unique origin + unsafe-eval CSP); do not add iframe sandbox=.
  frame.src = sandboxUrl

  const postToFrame = (message: object, transfer?: Transferable[]): void => {
    const win = frame.contentWindow
    if (!win || disposed) return
    win.postMessage(message, '*', transfer)
  }

  const sendLoad = (): void => {
    if (disposed || !projectBuffer || !iframeReady) return
    // Transfer a copy so we keep projectBuffer for restarts.
    const copy = projectBuffer.slice(0)
    pendingLoad = true
    setStatus('Loading project into stage…')
    postToFrame(createLoadProjectMessage(copy), [copy])
  }

  const onMessage = (event: MessageEvent): void => {
    if (disposed) return
    if (event.source !== frame.contentWindow) return
    if (!isSb3PlayerMessage(event.data)) return
    const data = event.data as Sb3PlayerSandboxToHost
    if (data.type === 'READY') {
      iframeReady = true
      sendLoad()
      return
    }
    if (data.type === 'LOADED') {
      pendingLoad = false
      setStatus('Running · click stage for keyboard')
      return
    }
    if (data.type === 'ERROR') {
      pendingLoad = false
      setStatus(data.message || 'Scratch stage failed', 'bad')
    }
  }

  window.addEventListener('message', onMessage)

  frame.addEventListener('load', () => {
    if (disposed) return
    iframeReady = true
    // Sandbox may have already posted READY before we listened; load anyway.
    sendLoad()
  })

  void projectBlob
    .arrayBuffer()
    .then((buffer) => {
      if (disposed || signal?.aborted) return
      projectBuffer = buffer
      sendLoad()
    })
    .catch((error: unknown) => {
      if (disposed) return
      setStatus(error instanceof Error ? error.message : 'Could not read .sb3', 'bad')
    })

  const greenFlag = (): void => {
    if (disposed) return
    if (pendingLoad) return
    postToFrame(createControlMessage('GREEN_FLAG'))
    setStatus('Running · click stage for keyboard')
  }

  const stop = (): void => {
    if (disposed) return
    postToFrame(createControlMessage('STOP'))
    setStatus('Stopped')
  }

  greenBtn.addEventListener('click', () => greenFlag())
  stopBtn.addEventListener('click', () => stop())

  const dispose = (): void => {
    if (disposed) return
    disposed = true
    window.removeEventListener('message', onMessage)
    try {
      postToFrame(createControlMessage('DISPOSE'))
    } catch {
      // ignore
    }
    frame.src = 'about:blank'
    root.remove()
    projectBuffer = null
  }

  signal?.addEventListener(
    'abort',
    () => {
      dispose()
    },
    { once: true },
  )

  return { root, setStatus, greenFlag, stop, dispose }
}
