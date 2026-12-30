/**
 * Agent definition discovery and the tool join.
 *
 * Discovery mirrors `packages/pi-core/src/extensions/subagent.ts` rather than importing it: the
 * two packages couple through settings keys and flags, never imports (NFR2).
 */

import * as fs from 'node:fs'
import * as path from 'node:path'

import { CONFIG_DIR_NAME, getAgentDir, parseFrontmatter } from '@earendil-works/pi-coding-agent'

import type { ThinkingLevel } from './constants'
import { THINKING_LEVELS } from './constants'

export type AgentScope = 'user' | 'project' | 'both'
export type AgentSource = 'user' | 'project'

export interface AgentConfig {
  name: string
  description: string
  tools: string[] | undefined
  model: string | undefined
  thinkingLevel: ThinkingLevel | undefined
  systemPrompt: string
  source: AgentSource
  filePath: string
}

export interface AgentDiscoveryResult {
  agents: AgentConfig[]
  projectAgentsDir: string | null
}

interface AgentFrontmatter extends Record<string, unknown> {
  name?: unknown
  description?: unknown
  tools?: unknown
  model?: unknown
  thinkingLevel?: unknown
}

function parseThinkingLevel(value: unknown, filePath: string): ThinkingLevel | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'string' && THINKING_LEVELS.some((level) => level === value)) {
    return value as ThinkingLevel
  }
  throw new Error(`Invalid thinkingLevel in agent "${filePath}". Expected one of: ${THINKING_LEVELS.join(', ')}.`)
}

function parseToolList(value: unknown): string[] | undefined {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  const tools = raw
    .filter((tool): tool is string => typeof tool === 'string')
    .map((tool) => tool.trim())
    .filter(Boolean)
  return tools.length > 0 ? tools : undefined
}

function loadAgentsFromDir(dir: string, source: AgentSource): AgentConfig[] {
  const agents: AgentConfig[] = []
  if (!fs.existsSync(dir)) return agents

  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return agents
  }

  for (const entry of entries) {
    if (!entry.name.endsWith('.md')) continue
    if (!entry.isFile() && !entry.isSymbolicLink()) continue

    const filePath = path.join(dir, entry.name)
    let content: string
    try {
      content = fs.readFileSync(filePath, 'utf-8')
    } catch {
      continue
    }

    const { frontmatter, body } = parseFrontmatter<AgentFrontmatter>(content)
    if (typeof frontmatter.name !== 'string' || typeof frontmatter.description !== 'string') continue

    agents.push({
      name: frontmatter.name,
      description: frontmatter.description,
      tools: parseToolList(frontmatter.tools),
      model: typeof frontmatter.model === 'string' ? frontmatter.model : undefined,
      thinkingLevel: parseThinkingLevel(frontmatter.thinkingLevel, filePath),
      systemPrompt: body,
      source,
      filePath,
    })
  }

  return agents
}

function isDirectory(dirPath: string): boolean {
  try {
    return fs.statSync(dirPath).isDirectory()
  } catch {
    return false
  }
}

function findNearestProjectAgentsDir(cwd: string): string | null {
  let currentDir = cwd
  while (true) {
    const candidate = path.join(currentDir, CONFIG_DIR_NAME, 'agents')
    if (isDirectory(candidate)) return candidate

    const parentDir = path.dirname(currentDir)
    if (parentDir === currentDir) return null
    currentDir = parentDir
  }
}

export function discoverAgents(cwd: string, scope: AgentScope): AgentDiscoveryResult {
  const userDir = path.join(getAgentDir(), 'agents')
  const projectAgentsDir = findNearestProjectAgentsDir(cwd)

  const userAgents = scope === 'project' ? [] : loadAgentsFromDir(userDir, 'user')
  const projectAgents = scope === 'user' || !projectAgentsDir ? [] : loadAgentsFromDir(projectAgentsDir, 'project')

  const agentMap = new Map<string, AgentConfig>()
  if (scope === 'both') {
    for (const agent of userAgents) agentMap.set(agent.name, agent)
    for (const agent of projectAgents) agentMap.set(agent.name, agent)
  } else if (scope === 'user') {
    for (const agent of userAgents) agentMap.set(agent.name, agent)
  } else {
    for (const agent of projectAgents) agentMap.set(agent.name, agent)
  }

  return { agents: Array.from(agentMap.values()), projectAgentsDir }
}

export interface ToolJoin {
  /** Requested by the definition and allowed by the child profile. */
  kept: string[]
  /** Requested by the definition but not in the child profile: `--tools` registers it, lockdown drops it. */
  dropped: string[]
  /** In the child profile but not requested: `--tools` never registers it. */
  unused: string[]
}

/**
 * The inner join of a definition's `tools:` and the child's profile names (FR13). A definition
 * without `tools:` skips the join: `--tools` is not passed, so the profile alone decides.
 */
export function joinTools(definitionTools: string[] | undefined, profileTools: string[]): ToolJoin {
  const profile = new Set(profileTools)
  if (!definitionTools || definitionTools.length === 0) {
    return { kept: [...profileTools], dropped: [], unused: [] }
  }
  if (definitionTools.includes('*')) {
    return { kept: [...profileTools], dropped: [], unused: [] }
  }

  const requested = new Set(definitionTools)
  return {
    kept: definitionTools.filter((tool) => profile.has(tool)),
    dropped: definitionTools.filter((tool) => !profile.has(tool)),
    unused: profileTools.filter((tool) => !requested.has(tool)),
  }
}
