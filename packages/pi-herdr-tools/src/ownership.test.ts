import { describe, expect, it } from 'vitest'

import {
  forgetSpawned,
  isOwnChild,
  markKept,
  ownAddress,
  recordBaseline,
  recordSend,
  recordSettled,
  rememberSpawned,
  spawnedTerminals,
  turnState,
} from './ownership'
import { filterOwnChildren } from './target'

describe('isOwnChild', () => {
  const spawned = new Set(['t2n'])

  it('allows an address this session recorded from hc run', () => {
    expect(isOwnChild({ address: 't2n', spawned, own: 't2b', parent: undefined })).toBe(true)
  })

  it('allows a terminal herdr-core records as this terminal child', () => {
    expect(isOwnChild({ address: 't9', spawned, own: 't2b', parent: 't2b' })).toBe(true)
  })

  it('refuses a terminal someone else started', () => {
    expect(isOwnChild({ address: 't8', spawned, own: 't2b', parent: 't4' })).toBe(false)
    expect(isOwnChild({ address: 't8', spawned, own: 't2b', parent: undefined })).toBe(false)
  })

  it('refuses everything when this process has no address of its own', () => {
    expect(isOwnChild({ address: 't8', spawned, own: undefined, parent: 't2b' })).toBe(false)
    expect(isOwnChild({ address: 't8', spawned, own: undefined, parent: undefined })).toBe(false)
  })

  it('still allows a recorded spawn on a reloaded session that lost its own address', () => {
    expect(isOwnChild({ address: 't2n', spawned, own: undefined, parent: undefined })).toBe(true)
  })
})

describe('filterOwnChildren', () => {
  const spawned = new Set(['t2n'])

  it('keeps this session children and hides everything else', () => {
    const records = [
      { address: 't2n' },
      { address: 't2x', parent: 't2b' },
      { address: 't8', parent: 't4' },
      { address: 't9' },
      {},
    ]
    const { children, hidden } = filterOwnChildren(records, spawned, 't2b')
    expect(children.map((record) => record.address)).toEqual(['t2n', 't2x'])
    expect(hidden).toBe(3)
  })

  it("hides the person's own terminals even when the session has no address of its own", () => {
    const { children, hidden } = filterOwnChildren(
      [{ address: 't8', parent: 't2b' }, { address: 't2n' }],
      spawned,
      undefined,
    )
    expect(children.map((record) => record.address)).toEqual(['t2n'])
    expect(hidden).toBe(1)
  })
})

describe('spawn bookkeeping', () => {
  it('records addresses and exposes them', () => {
    expect(spawnedTerminals().has('t99')).toBe(false)
    rememberSpawned('t99')
    expect(spawnedTerminals().has('t99')).toBe(true)
  })
})

describe('turn ledger', () => {
  it('has no entry before anything is recorded', () => {
    expect(turnState('L1')).toBeUndefined()
  })

  it('expects the next turn after a send at the baseline', () => {
    recordBaseline('L2', 2)
    recordSend('L2', 2)
    expect(turnState('L2')).toEqual({ lastTurn: 3, interrupted: false, kept: false })
  })

  it('stays clean across send, settle and send again', () => {
    recordBaseline('L3', 2)
    recordSend('L3', 2)
    recordSettled('L3', 3)
    recordSend('L3', 3)
    expect(turnState('L3')).toEqual({ lastTurn: 4, interrupted: false, kept: false })
  })

  it('is interrupted when a person ran a turn first', () => {
    recordBaseline('L4', 2)
    recordSend('L4', 3)
    expect(turnState('L4')?.interrupted).toBe(true)
  })

  it('is interrupted when there was no baseline', () => {
    recordSend('L5', 0)
    expect(turnState('L5')?.interrupted).toBe(true)
  })

  it('is interrupted when the baseline turn was unknown', () => {
    recordBaseline('L6', undefined)
    recordSend('L6', 0)
    expect(turnState('L6')?.interrupted).toBe(true)
  })

  it('is interrupted when the send turn is unknown', () => {
    recordBaseline('L7', 2)
    recordSend('L7', undefined)
    expect(turnState('L7')).toEqual({ lastTurn: undefined, interrupted: true, kept: false })
  })

  it('marks a child kept', () => {
    markKept('L8')
    expect(turnState('L8')?.kept).toBe(true)
  })

  it('is cleared by forgetSpawned', () => {
    rememberSpawned('L9')
    recordBaseline('L9', 1)
    forgetSpawned('L9')
    expect(turnState('L9')).toBeUndefined()
  })
})

describe('ownAddress', () => {
  it('reads HC_TERMINAL_ID, and treats an empty value as absent', () => {
    expect(ownAddress({ HC_TERMINAL_ID: 't2b' })).toBe('t2b')
    expect(ownAddress({ HC_TERMINAL_ID: '' })).toBeUndefined()
    expect(ownAddress({})).toBeUndefined()
  })
})
