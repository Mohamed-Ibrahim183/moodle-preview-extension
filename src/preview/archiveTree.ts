import { detectPreviewKind, extensionOf } from '../lib/mime'
import type { PreviewKind } from '../lib/types'

export const MAX_ARCHIVE_ENTRIES = 200
export const MAX_ARCHIVE_MEMBER_BYTES = 25 * 1024 * 1024

export interface ArchiveEntryMeta {
  path: string
  size: number | null
  kind: PreviewKind
  nestedArchive: boolean
  unsafePath: boolean
}

export interface ArchiveTreeNode {
  name: string
  path: string
  type: 'dir' | 'file'
  children?: ArchiveTreeNode[]
  meta?: ArchiveEntryMeta
}

export function isUnsafeArchivePath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/')
  if (normalized.startsWith('/') || /:/.test(normalized.split('/')[0] ?? '')) return true
  return normalized.split('/').some((part) => part === '..' || part === '')
}

export function isArchiveFilename(filename: string): boolean {
  const ext = extensionOf(filename)
  return ext === 'zip' || ext === 'rar' || ext === '7z'
}

export function toArchiveEntryMeta(path: string, size: number | null): ArchiveEntryMeta {
  const unsafePath = isUnsafeArchivePath(path)
  const base = path.split('/').filter(Boolean).pop() ?? path
  const kind = detectPreviewKind(base)
  const nestedArchive = isArchiveFilename(base) || kind === 'archive'
  return {
    path,
    size,
    kind: unsafePath ? 'unsupported' : kind,
    nestedArchive,
    unsafePath,
  }
}

/** Build a nested file tree from flat archive paths (forward-slash separated). */
export function buildArchiveTree(entries: ArchiveEntryMeta[]): ArchiveTreeNode[] {
  const root: ArchiveTreeNode[] = []

  const ensureDir = (parts: string[], nodes: ArchiveTreeNode[]): ArchiveTreeNode[] => {
    let current = nodes
    let acc = ''
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part
      let dir = current.find((node) => node.type === 'dir' && node.name === part)
      if (!dir) {
        dir = { name: part, path: acc, type: 'dir', children: [] }
        current.push(dir)
      }
      current = dir.children!
    }
    return current
  }

  for (const entry of entries) {
    const parts = entry.path.replace(/\\/g, '/').split('/').filter(Boolean)
    if (parts.length === 0) continue
    const fileName = parts[parts.length - 1]!
    const parentParts = parts.slice(0, -1)
    const siblings = ensureDir(parentParts, root)
    if (siblings.some((node) => node.type === 'file' && node.path === entry.path)) continue
    siblings.push({
      name: fileName,
      path: entry.path,
      type: 'file',
      meta: entry,
    })
  }

  sortTree(root)
  return root
}

function sortTree(nodes: ArchiveTreeNode[]): void {
  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  })
  for (const node of nodes) {
    if (node.children) sortTree(node.children)
  }
}

export function countTreeFiles(nodes: ArchiveTreeNode[]): number {
  let count = 0
  for (const node of nodes) {
    if (node.type === 'file') count += 1
    else if (node.children) count += countTreeFiles(node.children)
  }
  return count
}

export interface ArchiveTreeCallbacks {
  onOpenFile: (entry: ArchiveEntryMeta) => void
}

export function renderArchiveFileTree(
  container: HTMLElement,
  tree: ArchiveTreeNode[],
  callbacks: ArchiveTreeCallbacks,
): void {
  container.replaceChildren()
  if (tree.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'msp-muted'
    empty.textContent = 'Archive has no entries (or exceeds safety caps).'
    container.appendChild(empty)
    return
  }

  const list = document.createElement('ul')
  list.className = 'msp-archive-tree'
  list.setAttribute('role', 'tree')
  for (const node of tree) {
    list.appendChild(renderNode(node, callbacks, 0))
  }
  container.appendChild(list)
}

function renderNode(
  node: ArchiveTreeNode,
  callbacks: ArchiveTreeCallbacks,
  depth: number,
): HTMLLIElement {
  const li = document.createElement('li')
  li.className = 'msp-archive-node'
  li.style.setProperty('--msp-depth', String(depth))
  li.setAttribute('role', 'treeitem')

  if (node.type === 'dir') {
    const details = document.createElement('details')
    details.className = 'msp-archive-dir'
    details.open = depth < 2

    const summary = document.createElement('summary')
    summary.className = 'msp-archive-dir-summary'
    summary.textContent = node.name

    const childList = document.createElement('ul')
    childList.className = 'msp-archive-tree'
    childList.setAttribute('role', 'group')
    for (const child of node.children ?? []) {
      childList.appendChild(renderNode(child, callbacks, depth + 1))
    }

    details.append(summary, childList)
    li.appendChild(details)
    return li
  }

  const meta = node.meta!
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'msp-archive-file'
  btn.title = meta.path

  const name = document.createElement('span')
  name.className = 'msp-archive-file-name'
  name.textContent = node.name

  const badge = document.createElement('span')
  badge.className = 'msp-archive-file-badge'
  const ext = extensionOf(node.name) || meta.kind
  const size = meta.size != null && meta.size > 0 ? ` · ${formatBytes(meta.size)}` : ''
  badge.textContent = `${ext}${size}`

  btn.append(name, badge)

  const blockedReason = fileBlockedReason(meta)
  if (blockedReason) {
    btn.disabled = true
    badge.textContent = `${ext}${size} · ${blockedReason}`
  } else {
    btn.addEventListener('click', () => callbacks.onOpenFile(meta))
  }

  li.appendChild(btn)
  return li
}

function fileBlockedReason(meta: ArchiveEntryMeta): string | null {
  if (meta.unsafePath) return 'unsafe path'
  if (meta.size != null && meta.size > MAX_ARCHIVE_MEMBER_BYTES) return 'too large'
  if (meta.kind === 'unsupported' && !meta.nestedArchive) return 'unsupported'
  return null
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
