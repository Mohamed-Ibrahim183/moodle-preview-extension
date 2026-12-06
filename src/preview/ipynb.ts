import { highlightCode, languageForNotebook } from './highlight'

const MAX_CELLS = 200
const MAX_SOURCE_CHARS = 200_000
const MAX_OUTPUT_CHARS = 80_000
const MAX_IMAGES = 40
const MAX_IMAGE_CHARS = 2_000_000

export type NotebookOutput =
  | { kind: 'text'; text: string }
  | { kind: 'image'; mime: 'image/png' | 'image/jpeg' | 'image/gif'; data: string }
  | { kind: 'error'; text: string }

export interface NotebookCellView {
  cellType: 'markdown' | 'code' | 'raw' | string
  source: string
  outputs: NotebookOutput[]
}

export interface ParsedNotebook {
  language: string
  cells: NotebookCellView[]
}

export function joinSource(source: unknown): string {
  if (typeof source === 'string') return source
  if (Array.isArray(source)) {
    return source.map((part) => (typeof part === 'string' ? part : String(part))).join('')
  }
  return ''
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n… truncated …`
}

function asMimePayload(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return joinSource(value)
  return ''
}

function pickImageOutput(data: Record<string, unknown>): NotebookOutput | null {
  for (const mime of ['image/png', 'image/jpeg', 'image/gif'] as const) {
    const payload = asMimePayload(data[mime]).replace(/\s+/g, '')
    if (!payload) continue
    if (payload.length > MAX_IMAGE_CHARS) {
      return {
        kind: 'text',
        text: `[${mime} output omitted — too large for preview]`,
      }
    }
    return { kind: 'image', mime, data: payload }
  }
  return null
}

export function parseOutputs(raw: unknown, imageBudget = { remaining: MAX_IMAGES }): NotebookOutput[] {
  if (!Array.isArray(raw)) return []
  const outputs: NotebookOutput[] = []

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const output = item as Record<string, unknown>
    const type = String(output.output_type ?? '')

    if (type === 'stream') {
      const text = truncate(asMimePayload(output.text), MAX_OUTPUT_CHARS)
      if (text) outputs.push({ kind: 'text', text })
      continue
    }

    if (type === 'error') {
      const ename = typeof output.ename === 'string' ? output.ename : 'Error'
      const evalue = typeof output.evalue === 'string' ? output.evalue : ''
      const traceback = Array.isArray(output.traceback)
        ? output.traceback.map((line) => String(line)).join('\n')
        : ''
      const text = truncate(
        [`${ename}: ${evalue}`, traceback].filter(Boolean).join('\n'),
        MAX_OUTPUT_CHARS,
      )
      outputs.push({ kind: 'error', text })
      continue
    }

    if (type === 'execute_result' || type === 'display_data') {
      const data =
        output.data && typeof output.data === 'object'
          ? (output.data as Record<string, unknown>)
          : {}

      // Intentionally ignore text/html and image/svg+xml — untrusted notebook HTML.
      const image = pickImageOutput(data)
      if (image) {
        if (image.kind === 'image') {
          if (imageBudget.remaining <= 0) {
            outputs.push({
              kind: 'text',
              text: '[additional image outputs omitted]',
            })
            continue
          }
          imageBudget.remaining -= 1
        }
        outputs.push(image)
        continue
      }

      const plain = asMimePayload(data['text/plain'])
      if (plain) {
        outputs.push({ kind: 'text', text: truncate(plain, MAX_OUTPUT_CHARS) })
      }
    }
  }

  return outputs
}

export function parseNotebook(jsonText: string): ParsedNotebook {
  let raw: unknown
  try {
    raw = JSON.parse(jsonText) as unknown
  } catch {
    throw new Error('Invalid notebook JSON.')
  }

  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { cells?: unknown }).cells)) {
    throw new Error('Invalid notebook: missing cells array.')
  }

  const nb = raw as {
    cells: unknown[]
    metadata?: { kernelspec?: { language?: string }; language_info?: { name?: string } }
  }

  const language =
    nb.metadata?.language_info?.name ||
    nb.metadata?.kernelspec?.language ||
    'python'

  const cells: NotebookCellView[] = []
  let sourceBudget = MAX_SOURCE_CHARS
  const imageBudget = { remaining: MAX_IMAGES }

  for (const cell of nb.cells.slice(0, MAX_CELLS)) {
    if (!cell || typeof cell !== 'object') continue
    const record = cell as Record<string, unknown>
    const rawType = String(record.cell_type ?? 'raw')
    const cellType =
      rawType === 'markdown' || rawType === 'code' || rawType === 'raw' ? rawType : 'raw'
    let source = joinSource(record.source)
    if (source.length > sourceBudget) {
      source = truncate(source, Math.max(0, sourceBudget))
      sourceBudget = 0
    } else {
      sourceBudget -= source.length
    }

    cells.push({
      cellType,
      source,
      outputs: cellType === 'code' ? parseOutputs(record.outputs, imageBudget) : [],
    })

    if (sourceBudget <= 0) break
  }

  return { language, cells }
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Preview aborted', 'AbortError')
  }
}

export async function renderIpynbPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
): Promise<() => void> {
  assertNotAborted(signal)
  container.replaceChildren()

  let parsed: ParsedNotebook
  try {
    parsed = parseNotebook(await blob.text())
  } catch (error) {
    assertNotAborted(signal)
    const el = document.createElement('div')
    el.className = 'msp-error'
    el.textContent =
      error instanceof Error ? error.message : 'Could not parse Jupyter notebook.'
    container.appendChild(el)
    return () => undefined
  }

  assertNotAborted(signal)

  const toolbar = document.createElement('div')
  toolbar.className = 'msp-text-toolbar'

  const meta = document.createElement('p')
  meta.className = 'msp-muted'
  meta.textContent = `${filename} · Jupyter notebook · ${parsed.cells.length} cell${
    parsed.cells.length === 1 ? '' : 's'
  } · ${parsed.language}`

  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'msp-icon-btn'
  copyBtn.textContent = 'Copy all'
  const plainAll = parsed.cells
    .map((cell, i) => {
      const header = `# %% [${cell.cellType}] ${i + 1}`
      const outs =
        cell.outputs.length > 0
          ? `\n\n# Output:\n${cell.outputs
              .map((out) => (out.kind === 'image' ? `[${out.mime} image]` : out.text))
              .join('\n')}`
          : ''
      return `${header}\n${cell.source}${outs}`
    })
    .join('\n\n')
  copyBtn.addEventListener('click', () => {
    void navigator.clipboard.writeText(plainAll).then(() => {
      copyBtn.textContent = 'Copied'
      window.setTimeout(() => {
        copyBtn.textContent = 'Copy all'
      }, 1200)
    })
  })

  toolbar.append(meta, copyBtn)

  const root = document.createElement('div')
  root.className = 'msp-notebook'

  const highlightLang = languageForNotebook(parsed.language)

  for (let i = 0; i < parsed.cells.length; i += 1) {
    assertNotAborted(signal)
    const cell = parsed.cells[i]!
    const article = document.createElement('article')
    article.className = `msp-nb-cell msp-nb-cell-${cell.cellType}`

    const label = document.createElement('div')
    label.className = 'msp-nb-cell-label'
    label.textContent = `${cell.cellType} [${i + 1}]`

    article.appendChild(label)

    if (cell.cellType === 'code') {
      const pre = document.createElement('pre')
      pre.className = 'msp-text msp-nb-source'
      pre.tabIndex = 0
      const highlighted = await highlightCode(cell.source, highlightLang)
      assertNotAborted(signal)
      if (highlighted) {
        pre.innerHTML = highlighted
        pre.classList.add('hljs')
      } else {
        pre.textContent = cell.source
      }
      article.appendChild(pre)

      for (const output of cell.outputs) {
        if (output.kind === 'image') {
          const figure = document.createElement('figure')
          figure.className = 'msp-nb-output msp-nb-output-image'
          const img = document.createElement('img')
          img.alt = 'Notebook output'
          img.src = `data:${output.mime};base64,${output.data}`
          figure.appendChild(img)
          article.appendChild(figure)
          continue
        }

        const outPre = document.createElement('pre')
        outPre.className =
          output.kind === 'error'
            ? 'msp-nb-output msp-nb-output-error'
            : 'msp-nb-output'
        outPre.textContent = output.text
        article.appendChild(outPre)
      }
    } else {
      const body = document.createElement('pre')
      body.className = 'msp-nb-markdown'
      body.textContent = cell.source
      article.appendChild(body)
    }

    root.appendChild(article)
  }

  if (parsed.cells.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'msp-muted'
    empty.textContent = 'Notebook has no cells.'
    root.appendChild(empty)
  }

  assertNotAborted(signal)
  container.append(toolbar, root)
  return () => undefined
}
