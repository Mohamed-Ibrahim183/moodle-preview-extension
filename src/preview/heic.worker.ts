import buildLibheif from 'libheif-csp'
import type { HeicWorkerRequest, HeicWorkerResponse } from './heic'

interface WorkerScope {
  onmessage: ((event: MessageEvent<HeicWorkerRequest>) => void) | null
  postMessage(message: HeicWorkerResponse): void
}

const scope = self as unknown as WorkerScope
let libheif: ReturnType<typeof buildLibheif> | undefined

async function decodeToJpeg(buffer: ArrayBuffer): Promise<Blob> {
  libheif ??= buildLibheif()
  const decoder = new libheif.HeifDecoder()
  const images = decoder.decode(new Uint8Array(buffer))
  try {
    if (images.length === 0) throw new Error('No image found in this HEIC file')
    // Grid tiles can precede the primary image in file order.
    const image = images.find((img) => img.is_primary()) ?? images[0]!
    const width = image.get_width()
    const height = image.get_height()

    const target = new ImageData(width, height)
    const pixels = await new Promise<ImageData>((resolve, reject) => {
      image.display(target, (result) => {
        if (result) resolve(result)
        else reject(new Error('HEIC decode failed'))
      })
    })

    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    context.putImageData(pixels, 0, 0)
    return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
  } finally {
    for (const image of images) image.free()
    if (decoder.decoder) libheif.heif_context_free(decoder.decoder)
  }
}

scope.onmessage = (event) => {
  const { id, buffer } = event.data
  decodeToJpeg(buffer).then(
    (blob) => scope.postMessage({ id, blob }),
    (error: unknown) =>
      scope.postMessage({
        id,
        error: error instanceof Error ? error.message : String(error),
      }),
  )
}
