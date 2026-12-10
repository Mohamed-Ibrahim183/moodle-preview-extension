import { describe, expect, it } from 'vitest'
import { detectPreviewKind } from '../lib/mime'
import { isHeicFilenameOrType, isHeicHeader, shouldDecodeAsHeic } from './heic'

function ftyp(major: string, compatible: string[] = []): Uint8Array<ArrayBuffer> {
  const size = 16 + compatible.length * 4
  const bytes = new Uint8Array(Math.max(size, 32))
  new DataView(bytes.buffer).setUint32(0, size)
  const write = (text: string, offset: number) => {
    for (let i = 0; i < 4; i++) bytes[offset + i] = text.charCodeAt(i)
  }
  write('ftyp', 4)
  write(major, 8)
  compatible.forEach((brand, i) => write(brand, 16 + i * 4))
  return bytes
}

describe('isHeicHeader', () => {
  it('accepts iPhone HEIC brands', () => {
    expect(isHeicHeader(ftyp('heic', ['mif1', 'heic']))).toBe(true)
    expect(isHeicHeader(ftyp('mif1', ['heic']))).toBe(true)
    expect(isHeicHeader(ftyp('hevc'))).toBe(true)
  })

  it('rejects AVIF even when it declares the generic mif1 brand', () => {
    expect(isHeicHeader(ftyp('avif', ['mif1']))).toBe(false)
    expect(isHeicHeader(ftyp('mif1', ['avif', 'miaf']))).toBe(false)
  })

  it('rejects MP4 and non-ISO-BMFF data', () => {
    expect(isHeicHeader(ftyp('isom', ['mp41']))).toBe(false)
    expect(isHeicHeader(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(false)
    expect(isHeicHeader(new Uint8Array(4))).toBe(false)
  })
})

describe('HEIC detection', () => {
  it('treats .heic/.heif files as images', () => {
    expect(detectPreviewKind('IMG_0001.HEIC')).toBe('image')
    expect(detectPreviewKind('photo.heif', 'application/octet-stream')).toBe('image')
    expect(detectPreviewKind('photo.heic', 'image/heic')).toBe('image')
  })

  it('matches by extension or MIME', () => {
    expect(isHeicFilenameOrType('a.HEIC', '')).toBe(true)
    expect(isHeicFilenameOrType('a.bin', 'image/heif')).toBe(true)
    expect(isHeicFilenameOrType('a.jpg', 'image/jpeg')).toBe(false)
  })

  it('sniffs HEIC content renamed to .jpg', async () => {
    const renamed = new Blob([ftyp('heic', ['mif1'])], { type: 'image/jpeg' })
    expect(await shouldDecodeAsHeic(renamed, 'IMG_0001.jpg')).toBe(true)
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])], { type: 'image/jpeg' })
    expect(await shouldDecodeAsHeic(jpeg, 'photo.jpg')).toBe(false)
  })
})
