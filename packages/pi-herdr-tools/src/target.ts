/**
 * The one pre-flight for the scoped tools, and the filter behind `hc_observe_subagent`'s `ls`.
 *
 * The boundary is the same everywhere: this session reaches the terminals it started and nothing
 * else, so a read cannot wander into the person's own work any more than a kill can.
 */

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

import { TERMINAL_ID_VAR } from './constants'
import { extractTerminals, failureText, readString, runHc } from './hc'
import { isOwnChild, ownAddress, spawnedTerminals } from './ownership'

/**
 * `undefined` when `address` is this session's to use, else the reason it is not — including what
 * herdr-core reports as the starter, and whether this process knows its own address at all.
 */
export async function requireOwnChild(
  pi: ExtensionAPI,
  cwd: string,
  address: string,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  const own = ownAddress()
  // `--all`, not the live list: ownership is about who started a terminal, and a child this session
  // started drops out of the live list the moment it exits or is killed — its `parent` still stands,
  // which is what makes it reachable after a reload has emptied the recorded spawn set.
  const result = await runHc(pi, ['ls', '--all', '--json'], { cwd, signal })
  if (result.code !== 0) return failureText(result, 'hc ls failed')

  const record = extractTerminals(result.stdout).find((item) => readString(item, 'address') === address)
  const parent = record ? readString(record, 'parent') : undefined
  if (isOwnChild({ address, spawned: spawnedTerminals(), own, parent })) return undefined

  const startedBy = record ? `it was started by ${parent ?? 'an unknown terminal'}` : 'no such terminal exists'
  const thisSession = own ? ` (this session is ${own})` : ` (this process has no ${TERMINAL_ID_VAR})`
  return `Refusing to use ${address}: ${startedBy}, not by this session${thisSession}. This session only reaches the terminals it started.`
}

/** Split `hc ls --json` records into this session's children and everything else. */
export function filterOwnChildren(
  records: readonly Record<string, unknown>[],
  spawned: ReadonlySet<string> = spawnedTerminals(),
  own: string | undefined = ownAddress(),
): {
  children: Record<string, unknown>[]
  hidden: number
} {
  const children: Record<string, unknown>[] = []
  let hidden = 0

  for (const record of records) {
    const address = readString(record, 'address')
    const parent = readString(record, 'parent')
    if (address !== undefined && isOwnChild({ address, spawned, own, parent })) children.push(record)
    else hidden++
  }
  return { children, hidden }
}
