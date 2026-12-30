/**
 * Herdr Tools Extension
 *
 * Registers custom tools that shell out to the `hc` CLI.
 */

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'

import { HC_SKILL } from './constants'
import type { ProgramAllowlist } from './settings'
import { readChildEnvSetting, readProgramsSetting } from './settings'
import { sweepChildren } from './sweep'
import { registerAgentTool } from './tools/agent'
import { registerManageTools } from './tools/control'
import { registerObserveTools } from './tools/observe'
import { registerRunTool } from './tools/run'

export default function (pi: ExtensionAPI) {
  let programs: ProgramAllowlist = new Map()
  let childEnv: string[] = []

  // Settings become available only after Pi binds the extension runtime.
  pi.on('session_start', () => {
    const settings = pi.getSettings()
    programs = readProgramsSetting(settings)
    childEnv = readChildEnvSetting(settings)
  })

  // The parent can no longer send follow-ups once its run settles.
  pi.on('agent_settled', async (_event, ctx) => {
    await sweepChildren(pi, ctx.cwd)
  })

  pi.registerTool({
    name: HC_SKILL,
    label: 'HC Skill',
    description: 'Run `hc --skill` and return its output.',
    parameters: Type.Object({}),
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      const { stdout, stderr, code } = await pi.exec('hc', ['--skill'], {
        cwd: ctx.cwd,
        ...(ctx.signal ? { signal: ctx.signal } : {}),
      })

      const text = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n')
      if (code === 0) {
        return { content: [{ type: 'text', text }], details: {} }
      }
      return {
        content: [{ type: 'text', text: text || `hc --skill exited with code ${code}.` }],
        details: {},
        isError: true,
      }
    },
  })

  registerObserveTools(pi)
  registerRunTool(
    pi,
    () => programs,
    () => childEnv,
  )
  registerManageTools(pi)
  registerAgentTool(pi, () => childEnv)
}
