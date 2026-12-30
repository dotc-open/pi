/**
 * Which terminals this Pi session may reach at all.
 *
 * Two independent signals, each meaning "this agent started it": the address recorded when
 * `hc run` returned it, and the `parent` herdr-core records for a terminal started with `hc run`.
 * The recorded set is exact and survives a busy or unmapped `parent` field; the parent field
 * survives a session reload that empties the set. Either one is enough.
 *
 * Everything else — the person's shells and agents, other sessions' children — is out of reach,
 * for reading as much as for ending.
 *
 * The turn ledger is the parent's own record of its sends to each child, so the end-of-turn sweep
 * can tell whether a person used the child too. A reload empties it, so older children are kept.
 */

import { TERMINAL_ID_VAR } from './constants'
import type { TurnState } from './interruption'

const spawned = new Set<string>()
const ledger = new Map<string, TurnState>()

function entry(address: string): TurnState {
  let state = ledger.get(address)
  if (state === undefined) {
    state = { interrupted: false, kept: false }
    ledger.set(address, state)
  }
  return state
}

/** A fresh child's turn before the parent's first send. */
export function recordBaseline(address: string, turn: number | undefined): void {
  entry(address).lastTurn = turn
}

/** A parent send that went in at `turn`; a turn past the last one the parent ran means a person ran one in between. */
export function recordSend(address: string, turn: number | undefined): void {
  const state = entry(address)
  if (turn === undefined || state.lastTurn === undefined || turn > state.lastTurn) state.interrupted = true
  state.lastTurn = turn === undefined ? undefined : turn + 1 // the turn this send's run will end on
}

/** The turn a parent run ended on, from `hc send --wait`. */
export function recordSettled(address: string, turn: number | undefined): void {
  entry(address).lastTurn = turn
}

/** Never safe-kill this child: it failed, timed out or reported `error`. */
export function markKept(address: string): void {
  entry(address).kept = true
}

/** The ledger entry, if the parent recorded any send. */
export function turnState(address: string): Readonly<TurnState> | undefined {
  return ledger.get(address)
}

/** Remember a terminal this session started, from `hc run`'s address. */
export function rememberSpawned(address: string): void {
  spawned.add(address)
}

/** Forget one, and its ledger entry, once `hc rm` has removed its record. */
export function forgetSpawned(address: string): void {
  spawned.delete(address)
  ledger.delete(address)
}

/** Addresses this session started and has not removed. */
export function spawnedTerminals(): ReadonlySet<string> {
  return spawned
}

/** This terminal's own address inside herdr-core, from the environment the core gave it. */
export function ownAddress(env: Record<string, string | undefined> = process.env): string | undefined {
  const value = env[TERMINAL_ID_VAR]
  return value === undefined || value.length === 0 ? undefined : value
}

/** The pure decision; the caller supplies `parent` from `hc ls --json`. */
export function isOwnChild(input: {
  address: string
  spawned: ReadonlySet<string>
  own: string | undefined
  parent: string | undefined
}): boolean {
  if (input.spawned.has(input.address)) return true
  return input.own !== undefined && input.parent === input.own
}
