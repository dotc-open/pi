/**
 * Observe tools, split by scope rather than by verb.
 *
 * `hc_observe_subagent` sees only the terminals this session started; `hc_observe_all` sees
 * everything herdr-core runs. Both take an `action`, so lockdown's per-tool levels are what decide
 * how far the agent may look.
 */

import type { ExtensionAPI, ExtensionToolContext } from '@earendil-works/pi-coding-agent'
import type { Static } from 'typebox'

import { HC_OBSERVE_ALL, HC_OBSERVE_SUBAGENT, READ_LINES, WAIT_POLL_MS, WAIT_TIMEOUT_MS } from '../constants'
import {
  errorResult,
  extractTerminals,
  failureText,
  isValidAddress,
  readLabel,
  readString,
  runHc,
  sleep,
  stripAnsi,
  textResult,
  truncate,
} from '../hc'
import { ObserveParams } from '../schema'
import { filterOwnChildren, requireOwnChild } from '../target'

type Scope = 'subagent' | 'all'
type ObserveArgs = Static<typeof ObserveParams>

function describe(record: Record<string, unknown>): string {
  const parts = [
    readString(record, 'address') ?? '(no address)',
    readString(record, 'status') ?? readString(record, 'state') ?? 'unknown',
  ]
  const name = readString(record, 'name')
  if (name) parts.push(`name=${name}`)
  const labels = record.labels
  if (typeof labels === 'object' && labels !== null && !Array.isArray(labels)) {
    const pairs = Object.entries(labels).filter(([, value]) => typeof value === 'string')
    if (pairs.length > 0) parts.push(`labels=${pairs.map(([key, value]) => `${key}=${String(value)}`).join(',')}`)
  }
  const parent = readString(record, 'parent')
  if (parent) parts.push(`parent=${parent}`)
  const program = readLabel(record, 'program')
  if (program) parts.push(`program=${program}`)
  const cwd = readString(record, 'cwd')
  if (cwd) parts.push(`cwd=${cwd}`)
  return parts.join('  ')
}

async function listTerminals(
  pi: ExtensionAPI,
  ctx: ExtensionToolContext,
  signal: AbortSignal | undefined,
  scope: Scope,
  all: boolean,
) {
  // `--all` keeps finished terminals in the listing; a killed one stays readable until `rm`.
  const result = await runHc(pi, all ? ['ls', '--all', '--json'] : ['ls', '--json'], { cwd: ctx.cwd, signal })
  if (result.code !== 0) return errorResult(failureText(result, 'hc ls failed'), {})

  const parsed = extractTerminals(result.stdout)
  if (parsed.length === 0) {
    return textResult(`No terminals parsed from hc ls. Raw output:\n${truncate(stripAnsi(result.stdout).trim())}`, {})
  }

  if (scope === 'all') return textResult(truncate(parsed.map(describe).join('\n')), { terminals: parsed })

  const { children, hidden } = filterOwnChildren(parsed)
  const body = children.length > 0 ? children.map(describe).join('\n') : 'This session has started no terminals.'
  const footer =
    hidden > 0 ? `\n\n(${hidden} other terminal${hidden === 1 ? '' : 's'} not shown: hc_observe_all lists those.)` : ''
  return textResult(`${body}${footer}`, { terminals: children, hidden })
}

async function readTerminal(
  pi: ExtensionAPI,
  ctx: ExtensionToolContext,
  signal: AbortSignal | undefined,
  address: string,
  lines: number | undefined,
) {
  const count = lines ?? READ_LINES
  const result = await runHc(pi, ['read', address, '--lines', String(count)], { cwd: ctx.cwd, signal })
  if (result.code !== 0) return errorResult(failureText(result, `Could not read ${address}`), { address })
  return textResult(truncate(stripAnsi(result.stdout)), { address, lines: count })
}

async function waitForTerminal(
  pi: ExtensionAPI,
  ctx: ExtensionToolContext,
  signal: AbortSignal | undefined,
  address: string,
  timeoutMs: number | undefined,
) {
  const timeout = timeoutMs ?? WAIT_TIMEOUT_MS
  const deadline = Date.now() + timeout

  while (true) {
    const result = await runHc(pi, ['ls', '--json'], { cwd: ctx.cwd, signal })
    if (result.code !== 0) return errorResult(failureText(result, 'hc ls failed'), { address })

    const record = extractTerminals(result.stdout).find((item) => readString(item, 'address') === address)
    if (!record) return errorResult(`Terminal ${address} is gone.`, { address, status: 'gone' })

    const status = readString(record, 'status')
    if (status === undefined) return textResult(`${address} reports no agent status.`, { address, status: 'none' })
    if (status !== 'working') {
      const note =
        status === 'blocked' ? ' Agent needs input.' : status === 'error' ? ' Agent errored; read its screen.' : ''
      return textResult(`${address} is ${status}.${note}`, { address, status })
    }
    if (Date.now() >= deadline) {
      return textResult(`Timed out after ${timeout} ms waiting for ${address}; it is still working.`, {
        address,
        status: 'working',
      })
    }
    await sleep(WAIT_POLL_MS, signal)
  }
}

async function observe(
  pi: ExtensionAPI,
  ctx: ExtensionToolContext,
  signal: AbortSignal | undefined,
  args: ObserveArgs,
  scope: Scope,
) {
  if (args.action === 'ls') return listTerminals(pi, ctx, signal, scope, args.all === true)

  const address = args.address
  if (address === undefined) return errorResult(`action "${args.action}" needs an address.`, {})
  if (!isValidAddress(address)) return errorResult(`Invalid terminal address: "${address}".`, {})

  if (scope === 'subagent') {
    const refusal = await requireOwnChild(pi, ctx.cwd, address, signal)
    if (refusal !== undefined) return errorResult(refusal, { address })
  }

  return args.action === 'read'
    ? readTerminal(pi, ctx, signal, address, args.lines)
    : waitForTerminal(pi, ctx, signal, address, args.timeoutMs)
}

export function registerObserveTools(pi: ExtensionAPI): void {
  pi.registerTool({
    name: HC_OBSERVE_SUBAGENT,
    label: 'HC Observe Subagent',
    description:
      "Observe the terminals this session started (`action`: ls, read, wait). The person's own terminals are out of " +
      'reach; `hc_observe_all` is the tool for those.',
    parameters: ObserveParams,
    async execute(_toolCallId, args, signal, _onUpdate, ctx) {
      return observe(pi, ctx, signal, args, 'subagent')
    },
  })

  pi.registerTool({
    name: HC_OBSERVE_ALL,
    label: 'HC Observe All',
    description: 'Observe every terminal herdr-core runs, whoever started it (`action`: ls, read, wait). Read-only.',
    parameters: ObserveParams,
    async execute(_toolCallId, args, signal, _onUpdate, ctx) {
      return observe(pi, ctx, signal, args, 'all')
    },
  })
}
