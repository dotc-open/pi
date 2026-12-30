import { describe, expect, it } from 'vitest'

import { sweepDecision, type TurnState, wasInterrupted } from './interruption'

const untouched: TurnState = { lastTurn: 3, interrupted: false, kept: false }

describe('wasInterrupted', () => {
  it('is false when the turn is the one the parent last ran on', () => {
    expect(wasInterrupted(untouched, 3)).toBe(false)
  })

  it('is false when the current turn is lower', () => {
    expect(wasInterrupted(untouched, 2)).toBe(false)
  })

  it('is true when the current turn is higher', () => {
    expect(wasInterrupted(untouched, 4)).toBe(true)
  })

  it('is true when the last turn is unknown', () => {
    expect(wasInterrupted({ interrupted: false, kept: false }, 3)).toBe(true)
  })

  it('is true when the current turn is unknown', () => {
    expect(wasInterrupted(untouched, undefined)).toBe(true)
  })

  it('is true when there is no state', () => {
    expect(wasInterrupted(undefined, 3)).toBe(true)
  })

  it('is true when already marked interrupted, even with equal turns', () => {
    expect(wasInterrupted({ ...untouched, interrupted: true }, 3)).toBe(true)
  })
})

describe('sweepDecision', () => {
  it('forgets a child whose record is gone', () => {
    expect(sweepDecision(undefined, untouched)).toBe('forget')
  })

  it('kills an untouched idle child', () => {
    expect(sweepDecision({ status: 'idle', turn: 3 }, untouched)).toBe('kill')
  })

  it('kills an untouched done child', () => {
    expect(sweepDecision({ status: 'done', turn: 3 }, untouched)).toBe('kill')
  })

  it('skips a working child', () => {
    expect(sweepDecision({ status: 'working', turn: 3 }, untouched)).toBe('skip')
  })

  it('skips a blocked child', () => {
    expect(sweepDecision({ status: 'blocked', turn: 3 }, untouched)).toBe('skip')
  })

  it('skips a child in error', () => {
    expect(sweepDecision({ status: 'error', turn: 3 }, untouched)).toBe('skip')
  })

  it('skips a child with no status', () => {
    expect(sweepDecision({ turn: 3 }, untouched)).toBe('skip')
  })

  it('skips a kept idle child', () => {
    expect(sweepDecision({ status: 'idle', turn: 3 }, { ...untouched, kept: true })).toBe('skip')
  })

  it('skips an idle child a person used', () => {
    expect(sweepDecision({ status: 'idle', turn: 4 }, untouched)).toBe('skip')
  })

  it('skips an idle child with no ledger state', () => {
    expect(sweepDecision({ status: 'idle', turn: 3 }, undefined)).toBe('skip')
  })
})
