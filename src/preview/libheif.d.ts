/** libheif (wasm2js, no unsafe-eval) shipped inside `heic-to`; aliased in vite.config.ts. */
declare module 'libheif-csp' {
  interface HeifImage {
    is_primary(): boolean
    get_width(): number
    get_height(): number
    display(target: ImageData, callback: (result: ImageData | null) => void): void
    free(): void
  }

  interface HeifDecoder {
    decoder: unknown
    decode(buffer: ArrayBuffer | Uint8Array): HeifImage[]
  }

  interface LibHeif {
    HeifDecoder: new () => HeifDecoder
    heif_context_free(context: unknown): void
  }

  const buildLibheif: () => LibHeif
  export default buildLibheif
}
