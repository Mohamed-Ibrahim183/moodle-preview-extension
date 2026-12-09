import JSZip from 'jszip'
import { mountSb3Stage } from './sb3-player/host'

const RASTER_FORMATS = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'])
const SVG_FORMATS = new Set(['svg', 'svg+xml'])

type Sb3PreviewAssetKind = 'raster' | 'svg' | 'other'

export interface Sb3AssetSummary {
  name: string
  md5ext: string | null
  assetId: string | null
  format: string | null
  previewKind: Sb3PreviewAssetKind
}

export interface Sb3TargetSummary {
  name: string
  isStage: boolean
  costumeCount: number
  soundCount: number
  variableCount: number
  listCount: number
  blockCount: number
  scriptCount: number
  costumes: Sb3AssetSummary[]
  sounds: Sb3AssetSummary[]
}

export interface Sb3ProjectSummary {
  targetCount: number
  spriteCount: number
  scriptCount: number
  blockCount: number
  extensions: string[]
  targets: Sb3TargetSummary[]
}

export function parseSb3ProjectJson(raw: unknown): Sb3ProjectSummary {
  const project = asRecord(raw)
  const targetsRaw = project ? project.targets : undefined
  if (!Array.isArray(targetsRaw)) {
    throw new Error('Invalid Scratch project: project.json is missing a targets array.')
  }

  const targets = targetsRaw.map((target, index) => parseTarget(target, index))
  if (targets.length === 0) {
    throw new Error('Invalid Scratch project: project.json has no targets.')
  }

  const extensions = toStringArray(project?.extensions)
  const spriteCount = targets.filter((target) => !target.isStage).length
  const scriptCount = targets.reduce((sum, target) => sum + target.scriptCount, 0)
  const blockCount = targets.reduce((sum, target) => sum + target.blockCount, 0)

  return {
    targetCount: targets.length,
    spriteCount,
    scriptCount,
    blockCount,
    extensions,
    targets,
  }
}

export async function loadSb3FromZip(
  blob: Blob,
): Promise<{ summary: Sb3ProjectSummary; zip: JSZip }> {
  const zip = await JSZip.loadAsync(blob)
  const projectFile = findZipFile(zip, ['project.json'])
  if (!projectFile) {
    throw new Error('Scratch project is missing project.json.')
  }

  const jsonText = await projectFile.async('string')
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw new Error('Scratch project.json is not valid JSON.')
  }

  return {
    summary: parseSb3ProjectJson(parsed),
    zip,
  }
}

export async function renderSb3Preview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
  signal?: AbortSignal,
): Promise<() => void> {
  assertNotAborted(signal)

  const root = document.createElement('div')
  root.className = 'msp-sb3'
  container.replaceChildren(root)

  let disposed = false
  let selectedToken = 0
  let currentCleanup: () => void = () => undefined
  let stageCleanup: (() => void) | undefined

  const cleanup = () => {
    if (disposed) return
    disposed = true
    selectedToken += 1
    stageCleanup?.()
    stageCleanup = undefined
    currentCleanup()
    currentCleanup = () => undefined
  }

  try {
    const { summary, zip } = await loadSb3FromZip(blob)
    assertNotAborted(signal)
    if (disposed) return cleanup

    const stageHost = document.createElement('div')
    stageHost.className = 'msp-sb3-stage-host'
    root.appendChild(stageHost)
    const stage = mountSb3Stage(stageHost, blob, { signal })
    stageCleanup = stage.dispose

    const meta = document.createElement('p')
    meta.className = 'msp-muted msp-sb3-meta'
    meta.textContent = buildProjectMeta(filename, summary)

    const layout = document.createElement('div')
    layout.className = 'msp-sb3-layout'

    const targetList = document.createElement('div')
    targetList.className = 'msp-sb3-targets'
    targetList.setAttribute('role', 'tablist')
    targetList.setAttribute('aria-label', 'Scratch project targets')

    const details = document.createElement('section')
    details.className = 'msp-sb3-details'

    root.append(meta, layout)
    layout.append(targetList, details)

    const buttons: HTMLButtonElement[] = []
    const selectTarget = async (targetIndex: number): Promise<void> => {
      const token = ++selectedToken
      currentCleanup()
      currentCleanup = () => undefined

      for (let i = 0; i < buttons.length; i++) {
        const isActive = i === targetIndex
        buttons[i]!.classList.toggle('is-active', isActive)
        buttons[i]!.setAttribute('aria-selected', isActive ? 'true' : 'false')
        buttons[i]!.setAttribute('tabindex', isActive ? '0' : '-1')
      }

      const target = summary.targets[targetIndex]
      if (!target) {
        details.replaceChildren()
        return
      }

      const objectUrls = new Set<string>()
      currentCleanup = () => {
        for (const url of objectUrls) URL.revokeObjectURL(url)
      }

      const header = document.createElement('div')
      header.className = 'msp-sb3-detail-head'

      const titleWrap = document.createElement('div')
      const title = document.createElement('h2')
      title.className = 'msp-sb3-title'
      title.textContent = target.name
      const subtitle = document.createElement('p')
      subtitle.className = 'msp-muted msp-sb3-subtitle'
      subtitle.textContent = target.isStage ? 'Stage' : 'Sprite'
      titleWrap.append(title, subtitle)

      const counts = document.createElement('div')
      counts.className = 'msp-sb3-counts'
      counts.append(
        createCountChip(`${target.costumeCount} costume${target.costumeCount === 1 ? '' : 's'}`),
        createCountChip(`${target.soundCount} sound${target.soundCount === 1 ? '' : 's'}`),
        createCountChip(`${target.variableCount} variable${target.variableCount === 1 ? '' : 's'}`),
        createCountChip(`${target.listCount} list${target.listCount === 1 ? '' : 's'}`),
        createCountChip(`${target.scriptCount} script${target.scriptCount === 1 ? '' : 's'}`),
        createCountChip(`${target.blockCount} block${target.blockCount === 1 ? '' : 's'}`),
      )

      header.append(titleWrap, counts)

      const sections = document.createElement('div')
      sections.className = 'msp-sb3-sections'

      const costumesSection = document.createElement('section')
      costumesSection.className = 'msp-sb3-section'
      const costumesHeading = document.createElement('h3')
      costumesHeading.className = 'msp-sb3-section-title'
      costumesHeading.textContent = 'Costumes'
      const costumeGrid = document.createElement('div')
      costumeGrid.className = 'msp-sb3-costumes'
      costumesSection.append(costumesHeading, costumeGrid)

      const soundsSection = document.createElement('section')
      soundsSection.className = 'msp-sb3-section'
      const soundsHeading = document.createElement('h3')
      soundsHeading.className = 'msp-sb3-section-title'
      soundsHeading.textContent = 'Sounds'
      soundsSection.appendChild(soundsHeading)

      if (target.sounds.length === 0) {
        soundsSection.appendChild(createMutedText('No sounds listed in project.json.'))
      } else {
        const soundList = document.createElement('ul')
        soundList.className = 'msp-sb3-sounds'
        for (const sound of target.sounds) {
          const item = document.createElement('li')
          item.className = 'msp-sb3-sound'

          const soundName = document.createElement('span')
          soundName.className = 'msp-sb3-sound-name'
          soundName.textContent = sound.name

          const soundMeta = document.createElement('span')
          soundMeta.className = 'msp-sb3-sound-meta'
          soundMeta.textContent = sound.format?.toUpperCase() ?? 'audio'

          item.append(soundName, soundMeta)
          soundList.appendChild(item)
        }
        soundsSection.appendChild(soundList)
      }

      sections.append(costumesSection, soundsSection)
      details.replaceChildren(header, sections)

      if (target.costumes.length === 0) {
        costumeGrid.appendChild(createMutedText('No costumes listed in project.json.'))
      } else {
        for (const costume of target.costumes) {
          const card = document.createElement('article')
          card.className = 'msp-sb3-costume'

          const preview = document.createElement('div')
          preview.className = 'msp-sb3-costume-preview'
          preview.textContent = 'Loading preview…'

          const name = document.createElement('div')
          name.className = 'msp-sb3-costume-name'
          name.textContent = costume.name

          const metaLine = document.createElement('div')
          metaLine.className = 'msp-sb3-costume-meta'
          metaLine.textContent = costume.format?.toUpperCase() ?? 'asset'

          card.append(preview, name, metaLine)
          costumeGrid.appendChild(card)

          if (costume.previewKind === 'svg') {
            preview.replaceChildren(createPlaceholderChip('SVG'))
            continue
          }

          if (costume.previewKind !== 'raster') {
            preview.replaceChildren(createPlaceholderChip('No preview'))
            continue
          }

          try {
            const costumeBlob = await extractSb3AssetBlob(zip, costume)
            assertNotAborted(signal)
            if (disposed || token !== selectedToken) return

            if (!costumeBlob) {
              preview.replaceChildren(createPlaceholderChip('Missing asset'))
              continue
            }

            const objectUrl = URL.createObjectURL(costumeBlob)
            objectUrls.add(objectUrl)

            const image = document.createElement('img')
            image.className = 'msp-sb3-costume-image'
            image.src = objectUrl
            image.alt = costume.name
            preview.replaceChildren(image)
          } catch (error) {
            // Abort while switching students/files — stop quietly; never reject the click path.
            if (isAbortError(error) || disposed || token !== selectedToken) return
            preview.replaceChildren(createPlaceholderChip('Preview failed'))
          }
        }
      }
    }

    for (let i = 0; i < summary.targets.length; i++) {
      const target = summary.targets[i]!
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'msp-sb3-target'
      button.setAttribute('role', 'tab')
      button.innerHTML =
        `<span class="msp-sb3-target-name">${escapeHtml(target.name)}</span>` +
        `<span class="msp-sb3-target-meta">${target.isStage ? 'Stage' : 'Sprite'} · ${target.scriptCount} script${target.scriptCount === 1 ? '' : 's'}</span>`
      button.addEventListener('click', () => {
        void selectTarget(i).catch((error) => {
          if (!isAbortError(error)) {
            details.replaceChildren(renderSb3Error(error))
          }
        })
      })
      buttons.push(button)
      targetList.appendChild(button)
    }

    await selectTarget(0)
    return cleanup
  } catch (error) {
    if (isAbortError(error)) throw error
    root.replaceChildren(renderSb3Error(error))
    return cleanup
  }
}

function parseTarget(raw: unknown, index: number): Sb3TargetSummary {
  const target = asRecord(raw)
  if (!target) {
    throw new Error(`Invalid Scratch project: target ${index + 1} is not an object.`)
  }

  const isStage = target.isStage === true
  const fallbackName = isStage ? 'Stage' : `Sprite ${index + 1}`
  const name = asNonEmptyString(target.name) ?? fallbackName

  const costumesRaw = Array.isArray(target.costumes) ? target.costumes : []
  const soundsRaw = Array.isArray(target.sounds) ? target.sounds : []
  const blocks = asRecord(target.blocks) ?? {}
  const variables = asRecord(target.variables) ?? {}
  const lists = asRecord(target.lists) ?? {}

  let scriptCount = 0
  for (const block of Object.values(blocks)) {
    const record = asRecord(block)
    if (record?.parent === null) scriptCount += 1
  }

  const costumes = costumesRaw.map((costume, costumeIndex) =>
    parseAsset(costume, `Costume ${costumeIndex + 1}`),
  )
  const sounds = soundsRaw.map((sound, soundIndex) =>
    parseAsset(sound, `Sound ${soundIndex + 1}`),
  )

  return {
    name,
    isStage,
    costumeCount: costumes.length,
    soundCount: sounds.length,
    variableCount: Object.keys(variables).length,
    listCount: Object.keys(lists).length,
    blockCount: Object.keys(blocks).length,
    scriptCount,
    costumes,
    sounds,
  }
}

function parseAsset(raw: unknown, fallbackName: string): Sb3AssetSummary {
  const asset = asRecord(raw)
  const name = asNonEmptyString(asset?.name) ?? fallbackName
  const md5ext = asNonEmptyString(asset?.md5ext)
  const assetId = asNonEmptyString(asset?.assetId)
  const format = normalizeFormat(asset?.dataFormat ?? asset?.format ?? md5ext?.split('.').pop())

  return {
    name,
    md5ext,
    assetId,
    format,
    previewKind: classifyPreviewKind(format),
  }
}

async function extractSb3AssetBlob(
  zip: JSZip,
  asset: Sb3AssetSummary,
): Promise<Blob | null> {
  const assetFile = findZipFile(zip, assetCandidateNames(asset))
  if (!assetFile) return null

  const bytes = await assetFile.async('uint8array')
  return new Blob([bytes.slice()], { type: mimeForFormat(asset.format) })
}

function assetCandidateNames(asset: Sb3AssetSummary): string[] {
  const candidates: string[] = []
  if (asset.md5ext) candidates.push(asset.md5ext)
  if (asset.assetId && asset.format) candidates.push(`${asset.assetId}.${asset.format}`)
  return candidates.map(normalizeZipPath).filter(Boolean)
}

function findZipFile(zip: JSZip, names: string[]): JSZip.JSZipObject | null {
  if (names.length === 0) return null

  const normalized = names.map((name) => normalizeZipPath(name)).filter(Boolean)
  for (const name of normalized) {
    const direct = zip.file(name) ?? zip.file(name.replace(/^\/+/, ''))
    if (direct && !direct.dir) return direct
  }

  const lowercase = normalized.map((name) => name.toLowerCase())
  for (const file of Object.values(zip.files)) {
    if (file.dir) continue
    const fileName = normalizeZipPath(file.name).toLowerCase()
    if (lowercase.some((name) => fileName === name || fileName.endsWith(`/${name}`))) {
      return file
    }
  }

  return null
}

function buildProjectMeta(filename: string, summary: Sb3ProjectSummary): string {
  const parts = [
    filename,
    'Scratch 3',
    `${summary.spriteCount} sprite${summary.spriteCount === 1 ? '' : 's'}`,
    `${summary.scriptCount} script${summary.scriptCount === 1 ? '' : 's'}`,
    `${summary.blockCount} block${summary.blockCount === 1 ? '' : 's'}`,
  ]
  if (summary.extensions.length > 0) {
    parts.push(`extensions: ${summary.extensions.join(', ')}`)
  }
  return parts.join(' · ')
}

function createCountChip(text: string): HTMLSpanElement {
  const chip = document.createElement('span')
  chip.className = 'msp-sb3-count'
  chip.textContent = text
  return chip
}

function createMutedText(text: string): HTMLParagraphElement {
  const paragraph = document.createElement('p')
  paragraph.className = 'msp-muted'
  paragraph.textContent = text
  return paragraph
}

function createPlaceholderChip(text: string): HTMLSpanElement {
  const chip = document.createElement('span')
  chip.className = 'msp-sb3-placeholder'
  chip.textContent = text
  return chip
}

function renderSb3Error(error: unknown): HTMLElement {
  const el = document.createElement('div')
  el.className = 'msp-error'
  el.textContent =
    error instanceof Error ? error.message : 'Could not open this Scratch project.'
  return el
}

function classifyPreviewKind(format: string | null): Sb3PreviewAssetKind {
  if (!format) return 'other'
  if (RASTER_FORMATS.has(format)) return 'raster'
  if (SVG_FORMATS.has(format)) return 'svg'
  return 'other'
}

function mimeForFormat(format: string | null): string {
  switch (format) {
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'gif':
      return 'image/gif'
    case 'bmp':
      return 'image/bmp'
    case 'webp':
      return 'image/webp'
    default:
      return 'application/octet-stream'
  }
}

function normalizeFormat(value: unknown): string | null {
  const text = asNonEmptyString(value)
  return text ? text.toLowerCase() : null
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    const text = asNonEmptyString(item)
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
  }
  return out
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function normalizeZipPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '')
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Preview aborted', 'AbortError')
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}
