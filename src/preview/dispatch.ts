import type { PreviewKind } from '../lib/types'
import { renderCsvPreview } from './csv'
import { renderImagePreview, type ImagePreviewControls } from './image'
import { renderPdfPreview } from './pdf'
import { renderXlsxPreview } from './xlsx'

export interface RenderResult {
  cleanup: () => void
  imageControls?: ImagePreviewControls
}

export async function renderPreview(
  kind: PreviewKind,
  container: HTMLElement,
  blob: Blob,
  filename: string,
): Promise<RenderResult> {
  switch (kind) {
    case 'image': {
      const result = renderImagePreview(container, blob, filename)
      return { cleanup: result.cleanup, imageControls: result.controls }
    }
    case 'pdf':
      return { cleanup: await renderPdfPreview(container, blob, filename) }
    case 'csv':
      return { cleanup: await renderCsvPreview(container, blob, filename) }
    case 'xlsx':
      return { cleanup: await renderXlsxPreview(container, blob, filename) }
    case 'unsupported': {
      const el = document.createElement('div')
      el.className = 'msp-error'
      el.textContent = 'Unsupported file type.'
      container.replaceChildren(el)
      return { cleanup: () => undefined }
    }
    default: {
      const _exhaustive: never = kind
      const el = document.createElement('div')
      el.className = 'msp-error'
      el.textContent = `Unhandled preview kind: ${String(_exhaustive)}`
      container.replaceChildren(el)
      return { cleanup: () => undefined }
    }
  }
}
