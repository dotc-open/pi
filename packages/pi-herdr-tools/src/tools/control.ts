/**
 * Manage tools, split by scope rather than by verb.
 *
 * `hc_manage_subagent` acts only on terminals this session started; `hc_manage_all` acts on
 * anything herdr-core runs. Both take an `action`, so lockdown's per-tool levels are what decide
 * how far the agent may reach.
 */

import type { ExtensionAPI, ExtensionToolContext } from '@earendil-works/pi-coding-agent'
import type { Static } from 'typebox'

import { BLOCKED_EXIT_CODE, HC_MANAGE_ALL, HC_MANAGE_SUBAGENT } from '../constants'
import { errorResult, extractSendResult, failureText, isValidAddress, runHc, textResult } from '../hc'
import { forgetSpawned, recordSend, spawnedTerminals } from '../ownership'
import { ManageParams } from '../schema'
import { requireOwnChild } from '../target'

type Scope = 'subagent' | 'all'
type ManageArgs = Static<typeof ManageParams>

async function sendText(
  pi: ExtensionAPI,
  ctx: ExtensionToolContext,
  signal: AbortSignal | undefined,
  address: string,
  text: string,
) {
  // `hc send` refuses a `blocked` terminal unless forced; answering one is this action's job.
  let result = await runHc(pi, ['send', '--json', address, text], { cwd: ctx.cwd, signal })
  let forced = false
  if (result.code === BLOCKED_EXIT_CODE) {
    forced = true
    result = await runHc(pi, ['send', '--json', '--force', address, text], { cwd: ctx.cwd, signal })
  }
  if (result.code !== 0) return errorResult(failureText(result, `Could not send to ${address}`), { address })
  // Only this session's children are in the ledger; the end-of-turn sweep reads it.
  if (spawnedTerminals().has(address)) recordSend(address, extractSendResult(result.stdout).turn)
  return textResult(
    forced
      ? `Sent to ${address} with --force: it was blocked, so this bypassed its own permission decision.`
      : `Sent to ${address}.`,
    { address, forced },
  )
}

async function killTerminal(
  pi: ExtensionAPI,
  ctx: ExtensionToolContext,
  signal: AbortSignal | undefined,
  address: string,
) {
  const result = await runHc(pi, ['kill', address], { cwd: ctx.cwd, signal })
  if (result.code !== 0) return errorResult(failureText(result, `Could not kill ${address}`), { address })
  return textResult(`Killed ${address}. Remove its record with a "rm" action when you are done reading it.`, {
    address,
  })
}

async function removeTerminal(
  pi: ExtensionAPI,
  ctx: ExtensionToolContext,
  signal: AbortSignal | undefined,
  address: string,
) {
  const result = await runHc(pi, ['rm', address], { cwd: ctx.cwd, signal })
  if (result.code !== 0) return errorResult(failureText(result, `Could not remove ${address}`), { address })
  forgetSpawned(address)
  return textResult(`Removed ${address}.`, { address })
}

async function manage(
  pi: ExtensionAPI,
  ctx: ExtensionToolContext,
  signal: AbortSignal | undefined,
  args: ManageArgs,
  scope: Scope,
) {
  if (!isValidAddress(args.address)) return errorResult(`Invalid terminal address: "${args.address}".`, {})

  if (scope === 'subagent') {
    const refusal = await requireOwnChild(pi, ctx.cwd, args.address, signal)
    if (refusal !== undefined) return errorResult(refusal, { address: args.address })
  }

  if (args.action === 'send') {
    if (args.text === undefined) return errorResult('action "send" needs text.', { address: args.address })
    return sendText(pi, ctx, signal, args.address, args.text)
  }
  return args.action === 'kill'
    ? killTerminal(pi, ctx, signal, args.address)
    : removeTerminal(pi, ctx, signal, args.address)
}

export function registerManageTools(pi: ExtensionAPI): void {
  for (const scope of ['subagent', 'all'] as const) {
    const who =
      scope === 'subagent' ? 'a terminal this session started' : 'any terminal herdr-core runs, whoever started it'
    pi.registerTool({
      name: scope === 'subagent' ? HC_MANAGE_SUBAGENT : HC_MANAGE_ALL,
      label: scope === 'subagent' ? 'HC Manage Subagent' : 'HC Manage All',
      description:
        `Manage ${who} (\`action\`: send, kill, rm). \`send\` types text in and answers a blocked agent with \`--force\`; ` +
        '`kill` ends a terminal and its tree; `rm` removes the record `hc` keeps readable after a kill.' +
        (scope === 'subagent'
          ? ' A child left idle is closed automatically when your turn ends, unless a person has used it; follow-ups must come before then.'
          : ''),
      parameters: ManageParams,
      async execute(_toolCallId, args, signal, _onUpdate, ctx) {
        return manage(pi, ctx, signal, args, scope)
      },
    })
  }
}
