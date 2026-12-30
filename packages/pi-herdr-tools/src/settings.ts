/**
 * Settings this extension reads: the `herdrTools.programs` allowlist, and the profile a
 * dispatched child would resolve (the lockdown pre-check and the FR13 tool join).
 */

import { SettingsManager } from '@earendil-works/pi-coding-agent'

import { DEFAULT_CHILD_ENV, SETTINGS_KEY } from './constants'

export type ProgramAllowlist = Map<string, string[]>

/** Same shape as `runNpmScript.validScripts`: plain whitespace-separated argv tokens, no shell syntax. */
const PROGRAM_ENTRY_PATTERN = /^[\w@./:=+-]+(?:[ \t]+[\w@./:=+-]+)*$/
const DEFAULT_TOOLS = ['read', 'edit', 'write', 'grep', 'find', 'ls']
const PROFILE_KEYS = ['lockdownSubagent', 'lockdown'] as const

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

/** Parse `herdrTools.programs`; absent or empty means `hc_run` starts nothing. */
export function readProgramsSetting(settings: unknown): ProgramAllowlist {
  const configuration = asRecord(settings)?.[SETTINGS_KEY]
  if (configuration !== undefined && !asRecord(configuration)) {
    throw new Error(`${SETTINGS_KEY} must be an object`)
  }

  const configured = asRecord(configuration)?.programs
  if (
    configured !== undefined &&
    (!Array.isArray(configured) ||
      !configured.every((program: unknown) => typeof program === 'string' && program.length > 0))
  ) {
    throw new Error(`${SETTINGS_KEY}.programs must be an array of non-empty strings`)
  }

  const programs: ProgramAllowlist = new Map()
  for (const program of (configured ?? []) as string[]) {
    if (!PROGRAM_ENTRY_PATTERN.test(program)) {
      throw new Error(`Unsupported ${SETTINGS_KEY}.programs entry: "${program}"`)
    }
    programs.set(program, program.split(/[ \t]+/))
  }
  return programs
}

/** `NAME`, or `PREFIX*` to forward every variable with that prefix. */
const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*\*?$/

/**
 * Parse `herdrTools.childEnv`: env names forwarded into `hc run` children. Absent means the TLS and
 * proxy default; an explicit list replaces it, and `[]` forwards nothing.
 */
export function readChildEnvSetting(settings: unknown): string[] {
  const configuration = asRecord(settings)?.[SETTINGS_KEY]
  if (configuration !== undefined && !asRecord(configuration)) {
    throw new Error(`${SETTINGS_KEY} must be an object`)
  }

  const configured = asRecord(configuration)?.childEnv
  if (
    configured !== undefined &&
    (!Array.isArray(configured) ||
      !configured.every((name: unknown) => typeof name === 'string' && ENV_NAME_PATTERN.test(name)))
  ) {
    throw new Error(`${SETTINGS_KEY}.childEnv must be an array of env names, optionally ending in *`)
  }

  return configured === undefined ? [...DEFAULT_CHILD_ENV] : (configured as string[])
}

export interface ChildProfile {
  defaultTools: string[]
  customTools: Record<string, string>
  /** `defaultTools` + `customTools` names, as pi-lockdown activates them. */
  toolNames: string[]
  packageSources: string[]
  lockdownLoaded: boolean
}

function firstProfile(settings: Record<string, unknown>): Record<string, unknown> | undefined {
  for (const key of PROFILE_KEYS) {
    const profile = asRecord(settings[key])
    if (profile) return profile
  }
  return undefined
}

function readToolNames(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((tool): tool is string => typeof tool === 'string')
}

function readCustomTools(value: unknown): Record<string, string> {
  const record = asRecord(value)
  if (!record) return {}
  const tools: Record<string, string> = {}
  for (const [name, level] of Object.entries(record)) {
    if (typeof level === 'string') tools[name] = level
  }
  return tools
}

function readPackageSources(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((entry) => (typeof entry === 'string' ? entry : asRecord(entry)?.source))
    .filter((source): source is string => typeof source === 'string')
}

/**
 * The profile the child Pi would resolve for `cwd`: pi-lockdown picks the first `lockdownSubagent`
 * then `lockdown` key found in project settings, then global, then its own defaults
 * (`packages/pi-lockdown/src/utils.ts:79-108`).
 */
export function resolveChildProfile(cwd: string): ChildProfile {
  const manager = SettingsManager.create(cwd)
  const project = asRecord(manager.getProjectSettings()) ?? {}
  const global = asRecord(manager.getGlobalSettings()) ?? {}

  const profile = firstProfile(project) ?? firstProfile(global)
  const defaultTools = readToolNames(profile?.defaultTools)
  const customTools = readCustomTools(profile?.customTools)
  const resolvedTools = defaultTools.length > 0 ? defaultTools : DEFAULT_TOOLS
  const packageSources = readPackageSources(asRecord(manager.getSettings())?.packages)

  return {
    defaultTools: resolvedTools,
    customTools,
    toolNames: Array.from(new Set([...resolvedTools, ...Object.keys(customTools)])),
    packageSources,
    lockdownLoaded: packageSources.some((source) => /pi-lockdown/.test(source)),
  }
}

export function lockdownMissingMessage(cwd: string): string {
  return (
    `Refusing to dispatch: no \`packages\` entry in the settings resolved for ${cwd} loads pi-lockdown, ` +
    'so the child would run with fewer restrictions than the caller. Add e.g. "npm:@dotc/pi-lockdown" to packages.'
  )
}
