import { describe, expect, it } from 'vitest'
import { base64ToUint8, isValidBytePayload, uint8ToBase64 } from './binary'

describe('binary helpers', () => {
  it('round-trips bytes through base64', () => {
    const input = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])
    const encoded = uint8ToBase64(input)
    const decoded = base64ToUint8(encoded)
    expect(Array.from(decoded)).toEqual(Array.from(input))
  })

  it('validates payload lengths', () => {
    const bytes = new Uint8Array([1, 2, 3])
    expect(isValidBytePayload(bytes, 3)).toBe(true)
    expect(isValidBytePayload(bytes, 2)).toBe(false)
    expect(isValidBytePayload(new ArrayBuffer(0), 0)).toBe(false)
  })
})
