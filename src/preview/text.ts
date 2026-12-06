import { ensureHostPermission } from '../lib/host'
import { extensionOf, isCodeFilename } from '../lib/mime'
import type { ExtensionMessage, ExtensionResponse } from '../lib/types'
import { highlightCode, languageForExt } from './highlight'
import { parseLinkSubmission, toMarkdownLink } from './linkSubmission'
import {
  applyFindHighlight,
  clearFindHighlight,
  countLines,
  findMatchOffsets,
  lineIndexAtOffset,
} from './textFind'

const MAX_CHARS = 400_000

export async function renderTextPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
): Promise<() => void> {
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')
  container.replaceChildren()

  let text = await blob.text()
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')
  let truncated = false
  if (text.length > MAX_CHARS) {
    text = text.slice(0, MAX_CHARS)
    truncated = true
  }

  const linkSubmission = parseLinkSubmission(text)
  let linkBanner: HTMLElement | null = null

  if (linkSubmission) {
    const { url } = linkSubmission
    linkBanner = document.createElement('div')
    linkBanner.className = 'msp-link-submission'
    linkBanner.setAttribute('role', 'region')
    linkBanner.setAttribute('aria-label', 'Link submission')

    const label = document.createElement('span')
    label.className = 'msp-link-submission-label'
    label.textContent = 'Link submission'

    const urlLink = document.createElement('a')
    urlLink.className = 'msp-link-submission-url'
    urlLink.href = url
    urlLink.target = '_blank'
    urlLink.rel = 'noopener noreferrer'
    urlLink.textContent = url
    urlLink.title = url
    urlLink.addEventListener('click', (event) => {
      event.preventDefault()
      window.open(url, '_blank', 'noopener,noreferrer')
    })

    const checkStatus = document.createElement('span')
    checkStatus.className = 'msp-muted msp-link-submission-status'
    checkStatus.setAttribute('aria-live', 'polite')

    const flashCopied = (btn: HTMLButtonElement, labelText: string) => {
      btn.textContent = 'Copied'
      window.setTimeout(() => {
        btn.textContent = labelText
      }, 1200)
    }

    const copyLinkBtn = document.createElement('button')
    copyLinkBtn.type = 'button'
    copyLinkBtn.className = 'msp-icon-btn'
    copyLinkBtn.textContent = 'Copy link'
    copyLinkBtn.title = 'Copy link'
    copyLinkBtn.addEventListener('click', () => {
      void navigator.clipboard.writeText(url).then(() => {
        flashCopied(copyLinkBtn, 'Copy link')
      })
    })

    const copyMdBtn = document.createElement('button')
    copyMdBtn.type = 'button'
    copyMdBtn.className = 'msp-icon-btn'
    copyMdBtn.textContent = 'Copy Markdown'
    copyMdBtn.title = 'Copy Markdown'
    copyMdBtn.addEventListener('click', () => {
      void navigator.clipboard.writeText(toMarkdownLink(url, filename)).then(() => {
        flashCopied(copyMdBtn, 'Copy Markdown')
      })
    })

    const openNewTabBtn = document.createElement('button')
    openNewTabBtn.type = 'button'
    openNewTabBtn.className = 'msp-icon-btn'
    openNewTabBtn.textContent = 'Open in new tab'
    openNewTabBtn.title = 'Open in new tab'
    openNewTabBtn.addEventListener('click', () => {
      window.open(url, '_blank', 'noopener,noreferrer')
    })

    const openGradingBtn = document.createElement('button')
    openGradingBtn.type = 'button'
    openGradingBtn.className = 'msp-icon-btn'
    openGradingBtn.textContent = 'Open in grading tab'
    openGradingBtn.title = 'Open in grading tab'
    openGradingBtn.addEventListener('click', () => {
      if (openGradingBtn.disabled) return
      openGradingBtn.disabled = true
      void (async () => {
        try {
          // Request optional host permission in the click gesture (SW request often fails).
          let origin: string
          try {
            origin = new URL(url).origin
          } catch {
            checkStatus.textContent = 'Invalid URL'
            return
          }
          const granted = await ensureHostPermission(origin)
          if (!granted) {
            checkStatus.textContent = 'Host permission denied'
            return
          }
          const message: ExtensionMessage = { type: 'OPEN_URL_IN_GRADING_TAB', url }
          try {
            const response = (await chrome.runtime.sendMessage(message)) as
              | ExtensionResponse
              | undefined
            if (!response?.ok) {
              checkStatus.textContent =
                response && !response.ok && response.error
                  ? response.error
                  : 'Could not open in grading tab'
            } else {
              checkStatus.textContent = ''
            }
          } catch {
            checkStatus.textContent = 'Could not open in grading tab'
          }
        } finally {
          openGradingBtn.disabled = false
        }
      })()
    })

    const checkLinkBtn = document.createElement('button')
    checkLinkBtn.type = 'button'
    checkLinkBtn.className = 'msp-icon-btn'
    checkLinkBtn.textContent = 'Check link'
    checkLinkBtn.title = 'Check link'
    checkLinkBtn.addEventListener('click', () => {
      checkLinkBtn.disabled = true
      checkStatus.textContent = 'Checking…'
      void (async () => {
        try {
          let origin: string
          try {
            origin = new URL(url).origin
          } catch {
            checkStatus.textContent = 'Invalid URL'
            return
          }
          const granted = await ensureHostPermission(origin)
          if (!granted) {
            checkStatus.textContent = 'Host permission denied'
            return
          }
          const message: ExtensionMessage = { type: 'CHECK_URL_REACHABLE', url }
          const response = (await chrome.runtime.sendMessage(message)) as
            | ExtensionResponse
            | undefined
          if (!response) {
            checkStatus.textContent = 'Check failed'
            return
          }
          if (!response.ok) {
            checkStatus.textContent = response.error || 'Check failed'
            return
          }
          if (response.reachable === true) {
            const statusPart =
              typeof response.status === 'number' ? ` · HTTP ${response.status}` : ''
            checkStatus.textContent = `Reachable${statusPart}`
            return
          }
          if (response.reachable === false) {
            const statusPart =
              typeof response.status === 'number' ? ` · HTTP ${response.status}` : ''
            const errPart = response.error ? ` · ${response.error}` : ''
            checkStatus.textContent = `Unreachable${statusPart}${errPart}`
            return
          }
          checkStatus.textContent = response.error || 'Check incomplete'
        } catch {
          checkStatus.textContent = 'Check failed'
        } finally {
          checkLinkBtn.disabled = false
        }
      })()
    })

    const actionsRow = document.createElement('div')
    actionsRow.className = 'msp-link-submission-actions'
    actionsRow.append(
      copyLinkBtn,
      copyMdBtn,
      openNewTabBtn,
      openGradingBtn,
      checkLinkBtn,
      checkStatus,
    )

    const head = document.createElement('div')
    head.className = 'msp-link-submission-head'
    head.append(label, urlLink)

    linkBanner.append(head, actionsRow)
  }

  const toolbar = document.createElement('div')
  toolbar.className = 'msp-text-toolbar'

  const meta = document.createElement('p')
  meta.className = 'msp-muted'
  meta.textContent = truncated
    ? `${filename} · text preview truncated to ${MAX_CHARS.toLocaleString()} characters`
    : `${filename} · text preview`

  const actions = document.createElement('div')
  actions.className = 'msp-text-toolbar-actions'

  const findInput = document.createElement('input')
  findInput.type = 'search'
  findInput.className = 'msp-text-find'
  findInput.placeholder = 'Find in file…'
  findInput.setAttribute('aria-label', 'Find in file')

  const findPrevBtn = document.createElement('button')
  findPrevBtn.type = 'button'
  findPrevBtn.className = 'msp-icon-btn'
  findPrevBtn.textContent = '◀'
  findPrevBtn.title = 'Previous match'
  findPrevBtn.setAttribute('aria-label', 'Previous match')

  const findNextBtn = document.createElement('button')
  findNextBtn.type = 'button'
  findNextBtn.className = 'msp-icon-btn'
  findNextBtn.textContent = '▶'
  findNextBtn.title = 'Next match'
  findNextBtn.setAttribute('aria-label', 'Next match')

  const findStatus = document.createElement('span')
  findStatus.className = 'msp-muted msp-text-find-status'
  findStatus.setAttribute('aria-live', 'polite')

  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'msp-icon-btn'
  copyBtn.textContent = 'Copy'
  copyBtn.addEventListener('click', () => {
    void navigator.clipboard.writeText(text).then(() => {
      copyBtn.textContent = 'Copied'
      window.setTimeout(() => {
        copyBtn.textContent = 'Copy'
      }, 1200)
    })
  })

  actions.append(findInput, findPrevBtn, findNextBtn, findStatus, copyBtn)
  toolbar.append(meta, actions)

  const view = document.createElement('div')
  view.className = 'msp-text-view'

  const lineCount = countLines(text)
  const gutter = document.createElement('div')
  gutter.className = 'msp-text-gutter'
  gutter.setAttribute('aria-hidden', 'true')
  const gutterLines: HTMLSpanElement[] = []
  for (let i = 1; i <= lineCount; i++) {
    const num = document.createElement('span')
    num.className = 'msp-text-line-num'
    num.textContent = String(i)
    gutter.append(num)
    gutterLines.push(num)
  }

  const pre = document.createElement('pre')
  pre.className = 'msp-text'
  pre.tabIndex = 0

  if (isCodeFilename(filename)) {
    const highlighted = await highlightCode(text, languageForExt(extensionOf(filename)))
    if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')
    if (highlighted) {
      pre.innerHTML = highlighted
      pre.classList.add('hljs')
    } else {
      pre.textContent = text
    }
  } else {
    pre.textContent = text
  }

  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')
  view.append(gutter, pre)
  if (linkBanner) {
    container.append(linkBanner, toolbar, view)
  } else {
    container.append(toolbar, view)
  }

  let matchOffsets: number[] = []
  let matchIndex = -1
  let activeGutterLine = -1

  const setActiveGutterLine = (lineIndex: number) => {
    if (activeGutterLine >= 0 && activeGutterLine < gutterLines.length) {
      gutterLines[activeGutterLine]!.classList.remove('is-active')
    }
    activeGutterLine = lineIndex
    if (lineIndex >= 0 && lineIndex < gutterLines.length) {
      gutterLines[lineIndex]!.classList.add('is-active')
    }
  }

  const scrollToLine = (lineIndex: number) => {
    if (lineCount <= 0) return
    const ratio = lineIndex / lineCount
    const target = ratio * view.scrollHeight - view.clientHeight / 3
    view.scrollTop = Math.max(0, Math.min(target, view.scrollHeight - view.clientHeight))
  }

  const updateFindStatus = () => {
    if (!findInput.value) {
      findStatus.textContent = ''
      return
    }
    if (matchOffsets.length === 0) {
      findStatus.textContent = 'No matches'
      return
    }
    findStatus.textContent = `${matchIndex + 1}/${matchOffsets.length}`
  }

  const showMatch = (index: number) => {
    if (matchOffsets.length === 0) {
      matchIndex = -1
      clearFindHighlight()
      setActiveGutterLine(-1)
      updateFindStatus()
      return
    }
    matchIndex = ((index % matchOffsets.length) + matchOffsets.length) % matchOffsets.length
    const start = matchOffsets[matchIndex]!
    const end = start + findInput.value.length
    const line = lineIndexAtOffset(text, start)
    setActiveGutterLine(line)
    scrollToLine(line)
    applyFindHighlight(pre, start, end)
    updateFindStatus()
  }

  const runFind = (resetIndex: boolean) => {
    const query = findInput.value
    if (!query) {
      matchOffsets = []
      matchIndex = -1
      clearFindHighlight()
      setActiveGutterLine(-1)
      updateFindStatus()
      return
    }
    matchOffsets = findMatchOffsets(text, query)
    if (matchOffsets.length === 0) {
      matchIndex = -1
      clearFindHighlight()
      setActiveGutterLine(-1)
      updateFindStatus()
      return
    }
    showMatch(resetIndex || matchIndex < 0 ? 0 : matchIndex)
  }

  findInput.addEventListener('input', () => {
    runFind(true)
  })
  findNextBtn.addEventListener('click', () => {
    if (matchOffsets.length === 0) {
      runFind(true)
      return
    }
    showMatch(matchIndex + 1)
  })
  findPrevBtn.addEventListener('click', () => {
    if (matchOffsets.length === 0) {
      runFind(true)
      return
    }
    showMatch(matchIndex - 1)
  })
  findInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (matchOffsets.length === 0) {
        runFind(true)
        return
      }
      showMatch(event.shiftKey ? matchIndex - 1 : matchIndex + 1)
    }
  })

  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return
    if (!container.isConnected) return
    const target = event.target
    if (
      target instanceof HTMLElement &&
      !container.contains(target) &&
      (target.tagName === 'TEXTAREA' ||
        target.tagName === 'INPUT' ||
        target.isContentEditable)
    ) {
      return
    }
    event.preventDefault()
    findInput.focus()
    findInput.select()
  }
  window.addEventListener('keydown', onKeyDown)

  return () => {
    window.removeEventListener('keydown', onKeyDown)
    clearFindHighlight()
  }
}
