/**
 * `hc_run`: start an allowlisted program in a new herdr-core terminal, fire-and-forget.
 */

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

import { HC_RUN } from '../constants'
import { errorResult, extractAddress, failureText, runHc, textResult, truncate, withEnv } from '../hc'
import { rememberSpawned } from '../ownership'
import { RunParams } from '../schema'
import type { ProgramAllowlist } from '../settings'

export function registerRunTool(
  pi: ExtensionAPI,
  getPrograms: () => ProgramAllowlist,
  getChildEnv: () => string[],
): void {
  pi.registerTool({
    name: HC_RUN,
    label: 'HC Run',
    description:
      'Start an allowlisted program in a new herdr-core terminal (`hc run --json [--cwd dir] [--label k=v] -- <program>`) ' +
      'and return its address immediately. `herdrTools.programs` must name the program; an absent or empty allowlist starts nothing.',
    parameters: RunParams,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const programs = getPrograms()
      const argv = programs.get(params.program)
      if (!argv) {
        const guidance =
          programs.size > 0
            ? Array.from(programs.keys()).join(', ')
            : 'none configured (set herdrTools.programs in Pi settings)'
        return errorResult(`Invalid program: "${params.program}". Must be one of: ${guidance}`, {})
      }

      // `--bg`: without it `hc run` streams the program's screen into this call and blocks.
      const [command, ...programArgs] = argv
      if (command === undefined) return errorResult(`Invalid program: "${params.program}".`, {})

      const args = ['run', '--bg', '--json']
      if (params.cwd !== undefined) args.push('--cwd', params.cwd)
      for (const [key, value] of Object.entries(params.labels ?? {})) args.push('--label', `${key}=${value}`)
      args.push('--', ...withEnv(command, programArgs, getChildEnv()))

      const result = await runHc(pi, args, { cwd: ctx.cwd, signal })
      if (result.code !== 0) return errorResult(failureText(result, 'hc run failed'), {})

      const address = extractAddress(result.stdout)
      if (!address) {
        return errorResult(
          `hc run did not report a terminal address: ${truncate(result.stdout.trim() || result.stderr.trim(), 2000)}`,
          {},
        )
      }

      rememberSpawned(address)
      return textResult(`Started ${params.program} at ${address}.`, { address, program: params.program, argv })
    },
  })
}
