import type { PreviewKind } from '../lib/types'
import { renderCsvPreview } from './csv'
import { renderImagePreview } from './image'
import { renderPdfPreview } from './pdf'
import { renderXlsxPreview } from './xlsx'

export async function renderPreview(
  kind: PreviewKind,
  container: HTMLElement,
  blob: Blob,
  filename: string,
): Promise<() => void> {
  switch (kind) {
    case 'image':
      return renderImagePreview(container, blob, filename)
    case 'pdf':
      return renderPdfPreview(container, blob, filename)
    case 'csv':
      return renderCsvPreview(container, blob, filename)
    case 'xlsx':
      return renderXlsxPreview(container, blob, filename)
    case 'unsupported': {
      const el = document.createElement('div')
      el.className = 'msp-error'
      el.textContent = 'Unsupported file type.'
      container.replaceChildren(el)
      return () => undefined
    }
    default: {
      const _exhaustive: never = kind
      const el = document.createElement('div')
      el.className = 'msp-error'
      el.textContent = `Unhandled preview kind: ${String(_exhaustive)}`
      container.replaceChildren(el)
      return () => undefined
    }
  }
}
