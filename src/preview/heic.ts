import { extensionOf } from '../lib/mime'

export interface HeicWorkerRequest {
  id: number
  buffer: ArrayBuffer
}

export type HeicWorkerResponse = { id: number; blob: Blob } | { id: number; error: string }

const HEIC_EXT = new Set(['heic', 'heif', 'hif'])
const HEIC_MIME = new Set(['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'])
const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1'])
/** `mif1`/`msf1` are generic HEIF brands that AVIF files also declare; Chrome renders AVIF itself. */
const AVIF_BRANDS = new Set(['avif', 'avis'])

function fourcc(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4))
}

/** True for an ISO-BMFF `ftyp` header whose brands mark HEIC/HEIF (not AVIF). */
export function isHeicHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || fourcc(bytes, 4) !== 'ftyp') return false
  const boxSize = Math.min(
    bytes.length,
    ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0,
  )
  const brands = [fourcc(bytes, 8)]
  for (let offset = 16; offset + 4 <= boxSize; offset += 4) brands.push(fourcc(bytes, offset))
  if (brands.some((brand) => AVIF_BRANDS.has(brand))) return false
  return brands.some((brand) => HEIC_BRANDS.has(brand))
}

export function isHeicFilenameOrType(filename: string, mimeType: string): boolean {
  return HEIC_EXT.has(extensionOf(filename)) || HEIC_MIME.has(mimeType.toLowerCase())
}

/** HEIC by name/MIME, or sniffed (iPhone photos are sometimes renamed to .jpg). */
export async function shouldDecodeAsHeic(blob: Blob, filename: string): Promise<boolean> {
  if (isHeicFilenameOrType(filename, blob.type)) return true
  const header = new Uint8Array(await blob.slice(0, 64).arrayBuffer())
  return isHeicHeader(header)
}

let worker: Worker | undefined
let nextId = 0
const pending = new Map<number, { resolve: (blob: Blob) => void; reject: (error: Error) => void }>()

function failAll(message: string): void {
  for (const { reject } of pending.values()) reject(new Error(message))
  pending.clear()
  worker?.terminate()
  worker = undefined
}

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<HeicWorkerResponse>) => {
    const entry = pending.get(event.data.id)
    if (!entry) return
    pending.delete(event.data.id)
    if ('blob' in event.data) entry.resolve(event.data.blob)
    else entry.reject(new Error(event.data.error))
  }
  worker.onerror = () => failAll('HEIC decoder failed to start')
  return worker
}

/** Decode HEIC/HEIF locally (libheif in a worker) to a JPEG blob the <img> can show. */
export async function decodeHeicToJpeg(blob: Blob, signal?: AbortSignal): Promise<Blob> {
  const buffer = await blob.arrayBuffer()
  if (signal?.aborted) throw new DOMException('Preview aborted', 'AbortError')
  const id = ++nextId
  return new Promise<Blob>((resolve, reject) => {
    const onAbort = (): void => {
      pending.delete(id)
      reject(new DOMException('Preview aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    pending.set(id, {
      resolve: (result) => {
        signal?.removeEventListener('abort', onAbort)
        resolve(result)
      },
      reject: (error) => {
        signal?.removeEventListener('abort', onAbort)
        reject(error)
      },
    })
    const request: HeicWorkerRequest = { id, buffer }
    getWorker().postMessage(request, [buffer])
  })
}
