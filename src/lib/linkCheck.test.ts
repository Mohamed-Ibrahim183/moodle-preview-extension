import { describe, expect, it, vi } from 'vitest'
import { tryFetchStatus } from './linkCheck'

describe('tryFetchStatus', () => {
  it('aborts the request signal after headers so an unread GET body is dropped', async () => {
    let requestSignal: AbortSignal | undefined
    const bodyCancel = vi.fn(async () => undefined)

    const fetchImpl = vi.fn(async (_href: string, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined
      expect(requestSignal?.aborted).toBe(false)
      return {
        status: 200,
        body: { cancel: bodyCancel },
      } as unknown as Response
    })

    const result = await tryFetchStatus(
      'https://example.com/large.bin',
      'GET',
      new AbortController().signal,
      fetchImpl,
    )

    expect(result).toEqual({ kind: 'response', status: 200 })
    expect(requestSignal?.aborted).toBe(true)
    expect(bodyCancel).not.toHaveBeenCalled()
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.com/large.bin',
      expect.objectContaining({
        method: 'GET',
        redirect: 'manual',
        headers: { Range: 'bytes=0-0' },
      }),
    )
  })

  it('does not send Range on HEAD', async () => {
    const fetchImpl = vi.fn(async (_href: string, init?: RequestInit) => {
      expect(init?.headers).toBeUndefined()
      return { status: 200, body: null } as unknown as Response
    })

    const result = await tryFetchStatus(
      'https://example.com/page',
      'HEAD',
      new AbortController().signal,
      fetchImpl,
    )

    expect(result).toEqual({ kind: 'response', status: 200 })
    expect(fetchImpl.mock.calls[0]?.[1]).not.toHaveProperty('headers')
  })

  it('propagates outer abort during fetch as a timeout', async () => {
    const outer = new AbortController()
    const fetchImpl = vi.fn((_href: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'))
        })
        outer.abort()
      })
    })

    const result = await tryFetchStatus(
      'https://example.com/slow',
      'GET',
      outer.signal,
      fetchImpl,
    )

    expect(result).toEqual({ kind: 'error', error: 'Timed out', aborted: true })
  })

  it('returns immediately when the outer signal is already aborted', async () => {
    const outer = new AbortController()
    outer.abort()
    const fetchImpl = vi.fn()

    const result = await tryFetchStatus(
      'https://example.com/x',
      'GET',
      outer.signal,
      fetchImpl,
    )

    expect(result).toEqual({ kind: 'error', error: 'Timed out', aborted: true })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
