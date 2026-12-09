/** postMessage protocol between side panel host and Scratch sandbox player. */

export const SB3_PLAYER_CHANNEL = 'msp-sb3-player' as const

export type Sb3PlayerHostToSandbox =
  | { channel: typeof SB3_PLAYER_CHANNEL; type: 'LOAD_PROJECT'; buffer: ArrayBuffer }
  | { channel: typeof SB3_PLAYER_CHANNEL; type: 'GREEN_FLAG' }
  | { channel: typeof SB3_PLAYER_CHANNEL; type: 'STOP' }
  | { channel: typeof SB3_PLAYER_CHANNEL; type: 'DISPOSE' }

export type Sb3PlayerSandboxToHost =
  | { channel: typeof SB3_PLAYER_CHANNEL; type: 'READY' }
  | { channel: typeof SB3_PLAYER_CHANNEL; type: 'LOADED' }
  | { channel: typeof SB3_PLAYER_CHANNEL; type: 'ERROR'; message: string }

export function isSb3PlayerMessage(data: unknown): data is Sb3PlayerHostToSandbox | Sb3PlayerSandboxToHost {
  if (!data || typeof data !== 'object') return false
  const msg = data as { channel?: unknown; type?: unknown }
  return msg.channel === SB3_PLAYER_CHANNEL && typeof msg.type === 'string'
}

export function createLoadProjectMessage(buffer: ArrayBuffer): Extract<
  Sb3PlayerHostToSandbox,
  { type: 'LOAD_PROJECT' }
> {
  return { channel: SB3_PLAYER_CHANNEL, type: 'LOAD_PROJECT', buffer }
}

export function createControlMessage(
  type: 'GREEN_FLAG' | 'STOP' | 'DISPOSE',
): Extract<Sb3PlayerHostToSandbox, { type: 'GREEN_FLAG' | 'STOP' | 'DISPOSE' }> {
  return { channel: SB3_PLAYER_CHANNEL, type }
}

export function createReadyMessage(): Extract<Sb3PlayerSandboxToHost, { type: 'READY' }> {
  return { channel: SB3_PLAYER_CHANNEL, type: 'READY' }
}

export function createLoadedMessage(): Extract<Sb3PlayerSandboxToHost, { type: 'LOADED' }> {
  return { channel: SB3_PLAYER_CHANNEL, type: 'LOADED' }
}

export function createErrorMessage(message: string): Extract<Sb3PlayerSandboxToHost, { type: 'ERROR' }> {
  return { channel: SB3_PLAYER_CHANNEL, type: 'ERROR', message }
}

export function errorMessageFromUnknown(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error.trim()) return error
  return 'Failed to run Scratch project.'
}
