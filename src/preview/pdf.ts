import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { looksLikePdf } from '../lib/mime'
import { getViewMemory, setViewMemory } from '../lib/viewMemory'
import { DEFAULT_PDF_MAX_PAGES } from '../lib/types'

GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const BASE_SCALE = 1.25
const PRELOAD_MARGIN = '240px'

export interface PdfRenderOptions {
  maxPages?: number
  sourceUrl?: string
}

export async function renderPdfPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
  options: PdfRenderOptions = {},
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

  const maxPages = Math.max(1, options.maxPages ?? DEFAULT_PDF_MAX_PAGES)
  const remembered = options.sourceUrl ? await getViewMemory(options.sourceUrl) : undefined
  let rotation = remembered?.rotation ?? 0
  let currentPage = remembered?.page ?? 1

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
    const limit = Math.min(total, maxPages)
    currentPage = Math.min(Math.max(1, currentPage), limit)
    const outputScale = window.devicePixelRatio || 1

    const root = document.createElement('div')
    root.className = 'msp-pdf'

    const tools = document.createElement('div')
    tools.className = 'msp-pdf-tools'

    const prevBtn = document.createElement('button')
    prevBtn.type = 'button'
    prevBtn.className = 'msp-icon-btn'
    prevBtn.textContent = '◀'

    const nextBtn = document.createElement('button')
    nextBtn.type = 'button'
    nextBtn.className = 'msp-icon-btn'
    nextBtn.textContent = '▶'

    const pageInput = document.createElement('input')
    pageInput.type = 'number'
    pageInput.className = 'msp-pdf-page-input'
    pageInput.min = '1'
    pageInput.max = String(limit)
    pageInput.value = String(currentPage)

    const pageMeta = document.createElement('span')
    pageMeta.className = 'msp-muted'

    const rotateBtn = document.createElement('button')
    rotateBtn.type = 'button'
    rotateBtn.className = 'msp-icon-btn'
    rotateBtn.textContent = 'Rotate'

    const searchInput = document.createElement('input')
    searchInput.type = 'search'
    searchInput.className = 'msp-pdf-search'
    searchInput.placeholder = 'Find in PDF…'

    const searchBtn = document.createElement('button')
    searchBtn.type = 'button'
    searchBtn.className = 'msp-icon-btn'
    searchBtn.textContent = 'Find'

    const searchStatus = document.createElement('span')
    searchStatus.className = 'msp-muted'

    tools.append(
      prevBtn,
      pageInput,
      pageMeta,
      nextBtn,
      rotateBtn,
      searchInput,
      searchBtn,
      searchStatus,
    )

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
    const firstViewport = firstPage.getViewport({ scale: BASE_SCALE, rotation })
    firstPage.cleanup()

    const slots: HTMLElement[] = []
    for (let pageNumber = 1; pageNumber <= limit; pageNumber++) {
      const slot = document.createElement('div')
      slot.className = 'msp-pdf-slot'
      slot.dataset.page = String(pageNumber)
      slot.id = `msp-pdf-page-${pageNumber}`
      slot.style.width = `${Math.floor(firstViewport.width)}px`
      slot.style.minHeight = `${Math.floor(firstViewport.height)}px`
      slot.setAttribute('aria-label', `${filename} page ${pageNumber}`)
      wrap.appendChild(slot)
      slots.push(slot)
    }

    assertNotAborted(signal)
    root.append(tools, wrap)
    container.replaceChildren(root)

    const persist = () => {
      if (!options.sourceUrl) return
      void setViewMemory(options.sourceUrl, { page: currentPage, rotation })
    }

    const updatePageChrome = () => {
      pageInput.value = String(currentPage)
      pageMeta.textContent = `/ ${limit}`
      prevBtn.disabled = currentPage <= 1
      nextBtn.disabled = currentPage >= limit
    }

    const scrollToPage = (pageNumber: number) => {
      currentPage = Math.min(Math.max(1, pageNumber), limit)
      updatePageChrome()
      persist()
      slots[currentPage - 1]?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }

    const renderSlot = (pageNumber: number, slot: HTMLElement): Promise<void> => {
      if (cancelled || signal?.aborted) return Promise.resolve()
      const existing = renderQueue.get(pageNumber)
      if (existing) return existing

      const task = (async () => {
        if (!pdf || cancelled) return
        slot.replaceChildren()

        const page = await pdf.getPage(pageNumber)
        if (cancelled || signal?.aborted) {
          page.cleanup()
          return
        }

        const viewport = page.getViewport({ scale: BASE_SCALE, rotation })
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

        const textLayer = document.createElement('div')
        textLayer.className = 'msp-pdf-text-layer'
        textLayer.style.width = canvas.style.width
        textLayer.style.height = canvas.style.height
        await appendTextLayer(page, viewport, textLayer)

        page.cleanup()

        if (cancelled || signal?.aborted) return
        const frame = document.createElement('div')
        frame.className = 'msp-pdf-frame'
        frame.append(canvas, textLayer)
        slot.style.width = canvas.style.width
        slot.style.minHeight = canvas.style.height
        slot.replaceChildren(frame)
      })().finally(() => {
        renderQueue.delete(pageNumber)
      })

      renderQueue.set(pageNumber, task)
      return task
    }

    const rerenderAll = async () => {
      observer?.disconnect()
      renderQueue.clear()
      for (const slot of slots) slot.replaceChildren()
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
      for (let i = 1; i < slots.length; i++) observer.observe(slots[i]!)
    }

    prevBtn.addEventListener('click', () => scrollToPage(currentPage - 1))
    nextBtn.addEventListener('click', () => scrollToPage(currentPage + 1))
    pageInput.addEventListener('change', () => {
      scrollToPage(Number(pageInput.value) || 1)
    })
    rotateBtn.addEventListener('click', () => {
      rotation = (rotation + 90) % 360
      persist()
      void rerenderAll()
    })

    const runSearch = async () => {
      const query = searchInput.value.trim().toLowerCase()
      if (!query || !pdf) {
        searchStatus.textContent = ''
        return
      }
      searchStatus.textContent = 'Searching…'
      for (let pageNumber = 1; pageNumber <= limit; pageNumber++) {
        if (cancelled || signal?.aborted) return
        const page = await pdf.getPage(pageNumber)
        const content = await page.getTextContent()
        page.cleanup()
        const hay = content.items
          .map((item) => ('str' in item ? String(item.str) : ''))
          .join(' ')
          .toLowerCase()
        if (hay.includes(query)) {
          searchStatus.textContent = `Found on page ${pageNumber}`
          await renderSlot(pageNumber, slots[pageNumber - 1]!)
          scrollToPage(pageNumber)
          return
        }
      }
      searchStatus.textContent = 'No matches'
    }

    searchBtn.addEventListener('click', () => {
      void runSearch()
    })
    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        void runSearch()
      }
    })

    updatePageChrome()
    await rerenderAll()
    if (currentPage > 1) {
      await renderSlot(currentPage, slots[currentPage - 1]!)
      scrollToPage(currentPage)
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

async function appendTextLayer(
  page: PDFPageProxy,
  viewport: { width: number; height: number; convertToViewportPoint: (x: number, y: number) => number[] },
  layer: HTMLElement,
): Promise<void> {
  try {
    const content = await page.getTextContent()
    for (const item of content.items) {
      if (!('str' in item) || !item.str) continue
      const tx = item.transform
      const [x, y] = viewport.convertToViewportPoint(tx[4], tx[5])
      const span = document.createElement('span')
      span.textContent = item.str
      span.style.left = `${x}px`
      span.style.top = `${viewport.height - y}px`
      span.style.fontSize = `${Math.max(6, Math.abs(tx[0]) || 10)}px`
      layer.appendChild(span)
    }
  } catch {
    // Text layer is best-effort for selection/search highlighting.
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
