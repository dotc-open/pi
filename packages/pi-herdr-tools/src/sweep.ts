/**
 * Safe-kill sweep: when the parent's run settles, end every idle child of this session that
 * only the parent used.
 *
 * Runs on `agent_settled`, when the parent can no longer send follow-ups. It skips working,
 * blocked, error, kept and interrupted children. Best-effort: it never throws and shows no UI.
 */

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

import { extractTerminals, readString, readTurn, runHc } from './hc'
import { sweepDecision } from './interruption'
import { forgetSpawned, spawnedTerminals, turnState } from './ownership'

/** End each spawned child the sweep decision allows; forget ones whose record is gone. */
export async function sweepChildren(pi: ExtensionAPI, cwd: string): Promise<void> {
  try {
    const spawned = [...spawnedTerminals()]
    if (spawned.length === 0) return

    // A failed list must not be read as "gone": keep everything.
    const listed = await runHc(pi, ['ls', '--json'], { cwd })
    if (listed.code !== 0) return

    // `ls` without `--all` lists live terminals only, so a child that exited on its own is absent -> 'forget'.
    const byAddress = new Map<string, Record<string, unknown>>()
    for (const record of extractTerminals(listed.stdout)) {
      const address = readString(record, 'address')
      if (address !== undefined) byAddress.set(address, record)
    }

    for (const address of spawned) {
      const record = byAddress.get(address)
      const decision = sweepDecision(
        record && { status: readString(record, 'status'), turn: readTurn(record) },
        turnState(address),
      )
      if (decision === 'forget') {
        forgetSpawned(address)
      } else if (decision === 'kill') {
        const killed = await runHc(pi, ['kill', address], { cwd })
        if (killed.code !== 0) continue
        // `kill` returns before the program is gone; `rm` refuses a live terminal.
        await runHc(pi, ['wait', address, '--timeout', '5'], { cwd })
        const removed = await runHc(pi, ['rm', address], { cwd })
        if (removed.code === 0) forgetSpawned(address)
      }
    }
  } catch {
    // Best-effort: a sweep failure keeps children, never breaks the session.
  }
}
