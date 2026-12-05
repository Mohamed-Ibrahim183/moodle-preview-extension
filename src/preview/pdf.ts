import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { looksLikePdf } from '../lib/mime'

GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const MAX_PAGES = 40
const BASE_SCALE = 1.25
const PRELOAD_MARGIN = '240px'

export async function renderPdfPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
): Promise<() => void> {
  assertNotAborted(signal)

  const bytes = new Uint8Array(await blob.arrayBuffer())
  assertNotAborted(signal)

  if (!looksLikePdf(bytes)) {
    container.replaceChildren()
    const error = document.createElement('div')
    error.className = 'msp-error'
    error.textContent =
      'File is not a valid PDF (missing %PDF- header). It may be mislabeled HTML or another format.'
    container.appendChild(error)
    return () => undefined
  }

  // Copy: getDocument may transfer ownership of the TypedArray.
  const data = bytes.slice()
  const loadingTask: PDFDocumentLoadingTask = getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: true,
  })

  let pdf: PDFDocumentProxy | undefined
  let cancelled = false
  let observer: IntersectionObserver | undefined
  const renderQueue = new Map<number, Promise<void>>()

  const cleanup = () => {
    cancelled = true
    observer?.disconnect()
    observer = undefined
    void loadingTask.destroy()
    if (pdf) void pdf.destroy()
  }

  const onAbort = () => cleanup()
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    pdf = await loadingTask.promise
    assertNotAborted(signal)
    if (cancelled) {
      cleanup()
      return () => undefined
    }

    const total = pdf.numPages
    const limit = Math.min(total, MAX_PAGES)
    const outputScale = window.devicePixelRatio || 1

    const wrap = document.createElement('div')
    wrap.className = 'msp-pdf-pages'

    const meta = document.createElement('p')
    meta.className = 'msp-muted'
    meta.textContent =
      total > limit
        ? `${filename} · showing ${limit} of ${total} pages (lazy)`
        : `${filename} · ${total} page${total === 1 ? '' : 's'}`
    wrap.appendChild(meta)

    const firstPage = await pdf.getPage(1)
    const firstViewport = firstPage.getViewport({ scale: BASE_SCALE })
    firstPage.cleanup()

    const slots: HTMLElement[] = []
    for (let pageNumber = 1; pageNumber <= limit; pageNumber++) {
      const slot = document.createElement('div')
      slot.className = 'msp-pdf-slot'
      slot.dataset.page = String(pageNumber)
      slot.style.width = `${Math.floor(firstViewport.width)}px`
      slot.style.minHeight = `${Math.floor(firstViewport.height)}px`
      slot.setAttribute('aria-label', `${filename} page ${pageNumber}`)
      wrap.appendChild(slot)
      slots.push(slot)
    }

    assertNotAborted(signal)
    container.replaceChildren(wrap)

    const renderSlot = (pageNumber: number, slot: HTMLElement): Promise<void> => {
      if (cancelled || signal?.aborted) return Promise.resolve()
      const existing = renderQueue.get(pageNumber)
      if (existing) return existing

      const task = (async () => {
        if (!pdf || cancelled) return
        if (slot.querySelector('canvas')) return

        const page = await pdf.getPage(pageNumber)
        if (cancelled || signal?.aborted) {
          page.cleanup()
          return
        }

        const viewport = page.getViewport({ scale: BASE_SCALE })
        const canvas = document.createElement('canvas')
        canvas.className = 'msp-pdf-page'
        canvas.width = Math.floor(viewport.width * outputScale)
        canvas.height = Math.floor(viewport.height * outputScale)
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`

        const context = canvas.getContext('2d')
        if (!context) {
          page.cleanup()
          return
        }

        const transform =
          outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined

        await page.render({
          canvasContext: context,
          viewport,
          transform,
        }).promise
        page.cleanup()

        if (cancelled || signal?.aborted) return
        slot.replaceChildren(canvas)
      })().finally(() => {
        renderQueue.delete(pageNumber)
      })

      renderQueue.set(pageNumber, task)
      return task
    }

    // First page immediately for fast paint; the rest when scrolled near.
    await renderSlot(1, slots[0]!)

    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || cancelled) continue
          const slot = entry.target as HTMLElement
          const pageNumber = Number(slot.dataset.page)
          if (!Number.isFinite(pageNumber) || pageNumber < 1) continue
          observer?.unobserve(slot)
          void renderSlot(pageNumber, slot)
        }
      },
      { root: null, rootMargin: PRELOAD_MARGIN, threshold: 0.01 },
    )

    for (let i = 1; i < slots.length; i++) {
      observer.observe(slots[i]!)
    }

    return () => {
      signal?.removeEventListener('abort', onAbort)
      cleanup()
    }
  } catch (error) {
    signal?.removeEventListener('abort', onAbort)
    cleanup()
    if (isAbortError(error) || cancelled || signal?.aborted) {
      return () => undefined
    }
    throw error
  }
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Preview aborted', 'AbortError')
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}
