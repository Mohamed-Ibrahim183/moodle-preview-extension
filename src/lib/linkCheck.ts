export type FetchStatusResult =
  | { kind: 'response'; status: number }
  | { kind: 'error'; error: string; aborted: boolean }

/** Minimal fetch shape used by the status probe (always called with a string URL). */
export type StatusFetch = (
  input: string,
  init?: RequestInit,
) => Promise<Response>

/**
 * Probe a URL for an HTTP status without retaining the response body.
 *
 * For GET, sends `Range: bytes=0-0` when servers honor it. After headers arrive,
 * aborts the fetch so an unread body is not transferred — `response.body.cancel()`
 * alone does not reliably stop network transfer when the stream was never read.
 */
export async function tryFetchStatus(
  href: string,
  method: 'HEAD' | 'GET',
  signal: AbortSignal,
  fetchImpl: StatusFetch = globalThis.fetch.bind(globalThis),
): Promise<FetchStatusResult> {
  const localController = new AbortController()
  const onOuterAbort = (): void => {
    localController.abort()
  }
  signal.addEventListener('abort', onOuterAbort)
  if (signal.aborted) {
    localController.abort()
  }

  try {
    if (localController.signal.aborted) {
      return { kind: 'error', error: 'Timed out', aborted: true }
    }

    const response = await fetchImpl(href, {
      method,
      signal: localController.signal,
      // Do not follow redirects: keeps the probe on the granted origin and
      // treats short-link 3xx as reachable without needing redirect-target permission.
      redirect: 'manual',
      // Prefer a 1-byte body when the server honors Range on GET fallback.
      ...(method === 'GET' ? { headers: { Range: 'bytes=0-0' } } : {}),
    })
    const status = response.status
    // Abort after headers so the GET body is not transferred/buffered.
    localController.abort()
    return { kind: 'response', status }
  } catch (error) {
    const aborted = signal.aborted
    const text = aborted
      ? 'Timed out'
      : error instanceof Error
        ? error.message
        : 'Network error'
    return { kind: 'error', error: text, aborted }
  } finally {
    signal.removeEventListener('abort', onOuterAbort)
  }
}
