import JSZip from 'jszip'
import { extensionOf } from '../lib/mime'
import type { PreviewKind } from '../lib/types'
import {
  buildArchiveTree,
  countTreeFiles,
  isUnsafeArchivePath,
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_MEMBER_BYTES,
  renderArchiveFileTree,
  toArchiveEntryMeta,
  type ArchiveEntryMeta,
} from './archiveTree'
import { listArchiveFileEntries, pickBestArchiveEntry } from './archivePick'

type ExtractMember = (path: string) => Promise<Blob>

interface OpenedArchive {
  tree: ReturnType<typeof buildArchiveTree>
  extract: ExtractMember
  terminate: () => void
}

interface LibarchiveCompressedFile {
  name: string
  size: number
  extract: () => Promise<File>
}

let libarchiveReady: Promise<void> | undefined

async function ensureLibarchive(): Promise<typeof import('libarchive.js')> {
  const mod = await import('libarchive.js')
  if (!libarchiveReady) {
    libarchiveReady = Promise.resolve().then(() => {
      // Served from /public/libarchive so worker + wasm stay side-by-side.
      const workerUrl = chrome.runtime.getURL('libarchive/worker-bundle.js')
      mod.Archive.init({
        workerUrl,
        getWorker: () =>
          new Worker(workerUrl, {
            type: 'module',
          }),
      })
    })
  }
  await libarchiveReady
  return mod
}

export interface ArchiveRenderOptions {
  /** Auto-open best member (default true). Nested archives pass false. */
  autoOpen?: boolean
}

export async function renderArchivePreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
  options: ArchiveRenderOptions = {},
): Promise<() => void> {
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')
  const autoOpen = options.autoOpen !== false

  const format = detectArchiveFormat(filename, blob)
  const root = document.createElement('div')
  root.className = 'msp-archive'

  const meta = document.createElement('p')
  meta.className = 'msp-muted'
  meta.textContent = `${filename} · loading ${format.toUpperCase()} archive…`

  const treeHost = document.createElement('div')
  treeHost.className = 'msp-archive-tree-host'

  const memberRoot = document.createElement('div')
  memberRoot.className = 'msp-archive-member'
  memberRoot.hidden = true

  root.append(meta, treeHost, memberRoot)
  container.replaceChildren(root)

  let nestedCleanup: (() => void) | undefined
  let terminateArchive: (() => void) | undefined

  try {
    const opened =
      format === 'zip' ? await openWithJsZip(blob) : await openWithLibarchive(blob, filename)

    terminateArchive = opened.terminate
    if (signal?.aborted) {
      opened.terminate()
      return () => undefined
    }

    const fileCount = countTreeFiles(opened.tree)
    const bestEntry = autoOpen
      ? pickBestArchiveEntry(listArchiveFileEntries(opened.tree))
      : null
    const bestBase = bestEntry
      ? (bestEntry.path.split('/').filter(Boolean).pop() ?? bestEntry.path)
      : null
    meta.textContent = bestBase
      ? `${filename} · ${format.toUpperCase()} · ${fileCount} file${fileCount === 1 ? '' : 's'} · opened ${bestBase}`
      : `${filename} · ${format.toUpperCase()} · ${fileCount} file${fileCount === 1 ? '' : 's'} · pick a file to preview`

    const onOpenFile = (entry: ArchiveEntryMeta): void => {
      void openArchiveMember(entry, opened.extract, memberRoot, signal, (cleanup) => {
        nestedCleanup?.()
        nestedCleanup = cleanup
      }).catch((error: unknown) => {
        memberRoot.hidden = false
        memberRoot.textContent =
          error instanceof Error ? error.message : 'Could not open archive entry'
      })
    }

    renderArchiveFileTree(treeHost, opened.tree, { onOpenFile })

    if (bestEntry && !signal?.aborted) {
      onOpenFile(bestEntry)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not open archive'
    meta.textContent = `${filename} · archive error`
    treeHost.replaceChildren()
    const err = document.createElement('div')
    err.className = 'msp-error'
    err.textContent = message
    treeHost.appendChild(err)
  }

  return () => {
    nestedCleanup?.()
    terminateArchive?.()
  }
}

function detectArchiveFormat(filename: string, blob: Blob): 'zip' | 'rar' | '7z' | 'archive' {
  const ext = extensionOf(filename)
  if (ext === 'rar') return 'rar'
  if (ext === '7z') return '7z'
  if (ext === 'zip') return 'zip'
  if (blob.type.includes('rar')) return 'rar'
  if (blob.type.includes('7z')) return '7z'
  return 'zip'
}

async function openWithJsZip(blob: Blob): Promise<OpenedArchive> {
  const zip = await JSZip.loadAsync(blob)
  const entries: ArchiveEntryMeta[] = []
  let totalDeclared = 0

  const files = Object.values(zip.files)
    .filter((entry) => !entry.dir)
    .sort((a, b) => a.name.localeCompare(b.name))

  for (const entry of files) {
    if (entries.length >= MAX_ARCHIVE_ENTRIES) break
    const size = declaredUncompressedSize(entry)
    if (size != null) {
      totalDeclared += size
      if (totalDeclared > MAX_ARCHIVE_MEMBER_BYTES * 4) break
    }
    entries.push(toArchiveEntryMeta(entry.name.replace(/\\/g, '/'), size))
  }

  return {
    tree: buildArchiveTree(entries),
    extract: async (path: string) => {
      if (isUnsafeArchivePath(path)) throw new Error('Unsafe archive path rejected.')
      const file = zip.file(path) ?? zip.file(path.replace(/^\//, ''))
      if (!file) throw new Error('Entry not found in ZIP.')
      const declared = declaredUncompressedSize(file)
      if (declared != null && declared > MAX_ARCHIVE_MEMBER_BYTES) {
        throw new Error('Entry exceeds the 25 MB preview limit.')
      }
      const bytes = await file.async('uint8array')
      if (bytes.byteLength > MAX_ARCHIVE_MEMBER_BYTES) {
        throw new Error('Entry exceeds the 25 MB preview limit.')
      }
      return new Blob([bytes.slice()])
    },
    terminate: () => undefined,
  }
}

async function openWithLibarchive(blob: Blob, filename: string): Promise<OpenedArchive> {
  const { Archive } = await ensureLibarchive()
  const file = new File([blob], filename, {
    type: blob.type || 'application/octet-stream',
  })
  const archive = await Archive.open(file)
  const filesObject = await archive.getFilesObject()
  const byPath = new Map<string, LibarchiveCompressedFile>()
  collectCompressedFiles(filesObject, '', byPath)

  const entries: ArchiveEntryMeta[] = []
  for (const [path, compressed] of byPath) {
    if (entries.length >= MAX_ARCHIVE_ENTRIES) break
    entries.push(toArchiveEntryMeta(path, compressed.size ?? null))
  }

  return {
    tree: buildArchiveTree(entries),
    extract: async (path: string) => {
      if (isUnsafeArchivePath(path)) throw new Error('Unsafe archive path rejected.')
      const normalized = path.replace(/^\/+/, '')
      const hit =
        byPath.get(normalized) ||
        [...byPath.entries()].find(
          ([key]) => key === normalized || key.endsWith(`/${normalized}`),
        )?.[1]
      if (!hit) throw new Error('Entry not found in archive.')
      const extracted = await hit.extract()
      if (extracted.size > MAX_ARCHIVE_MEMBER_BYTES) {
        throw new Error('Entry exceeds the 25 MB preview limit.')
      }
      return extracted
    },
    terminate: () => {
      void archive.close()
    },
  }
}

function collectCompressedFiles(
  node: unknown,
  prefix: string,
  out: Map<string, LibarchiveCompressedFile>,
): void {
  if (!node || typeof node !== 'object') return

  if (typeof (node as { extract?: unknown }).extract === 'function') {
    const file = node as LibarchiveCompressedFile
    const name = file.name || 'file'
    const path = prefix ? `${prefix}/${name}` : name
    out.set(path.replace(/\\/g, '/'), file)
    return
  }

  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const nextPrefix = prefix ? `${prefix}/${key}` : key
    if (
      value &&
      typeof value === 'object' &&
      typeof (value as { extract?: unknown }).extract === 'function'
    ) {
      out.set(nextPrefix.replace(/\\/g, '/'), value as LibarchiveCompressedFile)
    } else {
      collectCompressedFiles(value, nextPrefix, out)
    }
  }
}

async function openArchiveMember(
  entry: ArchiveEntryMeta,
  extract: ExtractMember,
  memberRoot: HTMLElement,
  signal: AbortSignal | undefined,
  setCleanup: (cleanup: (() => void) | undefined) => void,
): Promise<void> {
  if (signal?.aborted) return
  setCleanup(undefined)
  memberRoot.hidden = false
  memberRoot.replaceChildren()

  const loading = document.createElement('p')
  loading.className = 'msp-muted'
  loading.textContent = `Opening ${entry.path}…`
  memberRoot.appendChild(loading)

  const blob = await extract(entry.path)
  if (signal?.aborted) return

  const base = entry.path.split('/').filter(Boolean).pop() ?? entry.path
  const kind: PreviewKind = entry.nestedArchive ? 'archive' : entry.kind
  if (kind === 'unsupported') {
    memberRoot.textContent = 'This file type cannot be previewed.'
    return
  }

  memberRoot.replaceChildren()
  const heading = document.createElement('p')
  heading.className = 'msp-muted'
  heading.textContent = entry.path
  memberRoot.appendChild(heading)

  const host = document.createElement('div')
  memberRoot.appendChild(host)

  if (kind === 'archive') {
    const { renderArchivePreview: renderNested } = await import('./archive')
    const cleanup = await renderNested(host, blob, base, signal, { autoOpen: false })
    setCleanup(cleanup)
    return
  }

  const { renderPreview } = await import('./dispatch')
  const result = await renderPreview(kind, host, blob, base, signal)
  setCleanup(result.cleanup)
}

function declaredUncompressedSize(file: JSZip.JSZipObject): number | null {
  const data = (file as JSZip.JSZipObject & { _data?: { uncompressedSize?: number } })._data
  const size = data?.uncompressedSize
  return typeof size === 'number' && Number.isFinite(size) ? size : null
}
