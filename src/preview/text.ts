import { extensionOf, isCodeFilename } from '../lib/mime'
import { highlightCode, languageForExt } from './highlight'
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
  container.append(toolbar, view)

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
