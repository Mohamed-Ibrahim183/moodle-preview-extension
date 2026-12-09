import { describe, expect, it } from 'vitest'
import {
  SB3_PLAYER_CHANNEL,
  createControlMessage,
  createErrorMessage,
  createLoadProjectMessage,
  createLoadedMessage,
  createReadyMessage,
  errorMessageFromUnknown,
  isSb3PlayerMessage,
} from './protocol'

describe('sb3 player protocol', () => {
  it('tags load/control messages with the channel', () => {
    const buffer = new ArrayBuffer(8)
    expect(createLoadProjectMessage(buffer)).toEqual({
      channel: SB3_PLAYER_CHANNEL,
      type: 'LOAD_PROJECT',
      buffer,
    })
    expect(createControlMessage('GREEN_FLAG')).toEqual({
      channel: SB3_PLAYER_CHANNEL,
      type: 'GREEN_FLAG',
    })
    expect(createControlMessage('STOP').type).toBe('STOP')
    expect(createControlMessage('DISPOSE').type).toBe('DISPOSE')
  })

  it('builds sandbox → host status messages', () => {
    expect(createReadyMessage()).toEqual({ channel: SB3_PLAYER_CHANNEL, type: 'READY' })
    expect(createLoadedMessage()).toEqual({ channel: SB3_PLAYER_CHANNEL, type: 'LOADED' })
    expect(createErrorMessage('boom')).toEqual({
      channel: SB3_PLAYER_CHANNEL,
      type: 'ERROR',
      message: 'boom',
    })
  })

  it('narrows protocol messages and rejects unrelated payloads', () => {
    expect(isSb3PlayerMessage({ channel: SB3_PLAYER_CHANNEL, type: 'READY' })).toBe(true)
    expect(isSb3PlayerMessage({ channel: 'other', type: 'READY' })).toBe(false)
    expect(isSb3PlayerMessage({ type: 'READY' })).toBe(false)
    expect(isSb3PlayerMessage(null)).toBe(false)
  })

  it('stringifies unknown errors safely', () => {
    expect(errorMessageFromUnknown(new Error('Nope'))).toBe('Nope')
    expect(errorMessageFromUnknown('bad')).toBe('bad')
    expect(errorMessageFromUnknown({})).toBe('Failed to run Scratch project.')
  })
})
