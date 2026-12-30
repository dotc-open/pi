/**
 * Whether a child was touched by a person, and so whether the sweep may end it.
 *
 * The parent keeps its own record of each child's turn counter. If the child's turn moved past
 * the one the parent last ran on, someone else used it in between. Any doubt counts as
 * interrupted: a wrongly kept terminal costs a screen, a wrongly killed one costs a person's work.
 */

/** The parent's own record of a spawned child's turns. */
export interface TurnState {
  /** The turn the parent's last run on this child ended on. */
  lastTurn?: number | undefined
  /** A turn the parent did not start ran in between: a person used the child. */
  interrupted: boolean
  /** Never safe-kill: it failed, timed out or reported `error`; its screen holds the reason. */
  kept: boolean
}

/** What the sweep reads off `hc ls`. */
export interface ChildRecord {
  status?: string | undefined
  turn?: number | undefined
}

export type SweepDecision = 'kill' | 'skip' | 'forget'

/** True unless the child's turn is provably still the one the parent last ran on. */
export function wasInterrupted(state: TurnState | undefined, currentTurn: number | undefined): boolean {
  if (state === undefined || state.interrupted) return true
  if (state.lastTurn === undefined || currentTurn === undefined) return true
  return currentTurn > state.lastTurn
}

/** Kill only an untouched, settled, non-failed child; forget one whose record is gone. */
export function sweepDecision(record: ChildRecord | undefined, state: TurnState | undefined): SweepDecision {
  if (record === undefined) return 'forget' // the terminal record is gone
  // working/blocked: the parent isn't done, the next settle re-checks; error: the screen holds the reason
  if (record.status !== 'idle' && record.status !== 'done') return 'skip'
  if (state?.kept) return 'skip'
  if (wasInterrupted(state, record.turn)) return 'skip'
  return 'kill'
}
