import type { PreviewKind } from '../lib/types'
import { renderAudioPreview } from './audio'
import { renderCsvPreview } from './csv'
import { decodeHeicToJpeg, shouldDecodeAsHeic } from './heic'
import { renderImagePreview, type ImagePreviewControls } from './image'
import { renderTextPreview } from './text'
import { renderVideoPreview } from './video'

export interface RenderOptions {
  maxPdfPages?: number
  sourceUrl?: string
}

export interface RenderResult {
  cleanup: () => void
  imageControls?: ImagePreviewControls
}

/**
 * Heavy previewers (PDF.js, Mammoth, SheetJS, JSZip) are loaded on demand so opening
 * the side panel for an image/text file does not parse unused JS.
 */
export async function renderPreview(
  kind: PreviewKind,
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
  options: RenderOptions = {},
): Promise<RenderResult> {
  if (signal?.aborted) {
    throw new DOMException('Preview aborted', 'AbortError')
  }

  switch (kind) {
    case 'image': {
      let image = blob
      if (await shouldDecodeAsHeic(blob, filename)) {
        const status = document.createElement('p')
        status.className = 'msp-loading'
        status.textContent = 'Converting HEIC photo…'
        container.replaceChildren(status)
        try {
          image = await decodeHeicToJpeg(blob, signal)
        } catch (error) {
          if (signal?.aborted) throw error
          const el = document.createElement('div')
          el.className = 'msp-error'
          el.textContent = `Could not decode this HEIC image (${
            error instanceof Error ? error.message : 'unknown error'
          }). Use Open to download it from Moodle.`
          container.replaceChildren(el)
          return { cleanup: () => undefined }
        }
      }
      const result = renderImagePreview(container, image, filename)
      return { cleanup: result.cleanup, imageControls: result.controls }
    }
    case 'video': {
      const result = renderVideoPreview(container, blob, filename, signal)
      return { cleanup: result.cleanup }
    }
    case 'audio': {
      const result = renderAudioPreview(container, blob, filename, signal)
      return { cleanup: result.cleanup }
    }
    case 'pdf': {
      const { renderPdfPreview } = await import('./pdf')
      return {
        cleanup: await renderPdfPreview(container, blob, filename, signal, {
          maxPages: options.maxPdfPages,
          sourceUrl: options.sourceUrl,
        }),
      }
    }
    case 'csv':
      return { cleanup: await renderCsvPreview(container, blob, filename) }
    case 'xlsx': {
      const { renderXlsxPreview } = await import('./xlsx')
      return { cleanup: await renderXlsxPreview(container, blob, filename) }
    }
    case 'docx': {
      const { renderDocxPreview } = await import('./docx')
      return { cleanup: await renderDocxPreview(container, blob, filename, signal) }
    }
    case 'sb3': {
      const { renderSb3Preview } = await import('./sb3')
      return { cleanup: await renderSb3Preview(container, blob, filename, signal) }
    }
    case 'text':
      return { cleanup: await renderTextPreview(container, blob, filename, signal) }
    case 'ipynb': {
      const { renderIpynbPreview } = await import('./ipynb')
      return { cleanup: await renderIpynbPreview(container, blob, filename, signal) }
    }
    case 'onlinetext': {
      const { renderOnlineTextPreview } = await import('./onlinetext')
      return {
        cleanup: await renderOnlineTextPreview(
          container,
          blob,
          filename,
          signal,
          options.sourceUrl,
        ),
      }
    }
    case 'archive': {
      const { renderArchivePreview } = await import('./archive')
      return { cleanup: await renderArchivePreview(container, blob, filename, signal) }
    }
    case 'pptx': {
      const { renderPptxPreview } = await import('./pptx')
      return { cleanup: await renderPptxPreview(container, blob, filename, signal) }
    }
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
