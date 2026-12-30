import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { discoverAgents, joinTools } from './agents'

const roots: string[] = []

function fixture(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'pi-hc-agents-'))
  roots.push(root)
  const dir = join(root, '.pi', 'agents')
  mkdirSync(dir, { recursive: true })
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('discoverAgents', () => {
  it('reads the same frontmatter subagent reads', () => {
    const cwd = fixture({
      'helper.md':
        '---\nname: helper\ndescription: Helps\ntools: read, grep\nmodel: test/model\nthinkingLevel: low\n---\nBody text\n',
    })

    const discovery = discoverAgents(cwd, 'project')
    expect(discovery.projectAgentsDir).toBe(join(cwd, '.pi', 'agents'))
    expect(discovery.agents).toHaveLength(1)

    const agent = discovery.agents[0]
    expect(agent).toMatchObject({
      name: 'helper',
      description: 'Helps',
      tools: ['read', 'grep'],
      model: 'test/model',
      thinkingLevel: 'low',
      source: 'project',
      filePath: join(cwd, '.pi', 'agents', 'helper.md'),
    })
    expect(agent?.systemPrompt.trim()).toBe('Body text')
  })

  it('skips files without a name or description, and non-markdown files', () => {
    const cwd = fixture({ 'bad.md': '---\nname: bad\n---\nbody\n', 'notes.txt': 'not an agent' })
    expect(discoverAgents(cwd, 'project').agents).toEqual([])
  })

  it('finds the nearest project agents dir from a nested cwd', () => {
    const cwd = fixture({ 'p.md': '---\nname: p\ndescription: d\n---\nbody\n' })
    const nested = join(cwd, 'packages', 'a')
    mkdirSync(nested, { recursive: true })
    expect(discoverAgents(nested, 'project').agents.map((agent) => agent.name)).toEqual(['p'])
  })

  it('returns nothing for a directory with no project agents', () => {
    const cwd = fixture({})
    expect(discoverAgents(cwd, 'project')).toEqual({ agents: [], projectAgentsDir: join(cwd, '.pi', 'agents') })
  })
})

describe('joinTools', () => {
  it('intersects the definition with the profile', () => {
    expect(
      joinTools(['read', 'grep', 'hc_observe_subagent'], ['read', 'grep', 'find', 'ls', 'hc_observe_subagent']),
    ).toEqual({
      kept: ['read', 'grep', 'hc_observe_subagent'],
      dropped: [],
      unused: ['find', 'ls'],
    })
  })

  it('reports one-sided names in both directions', () => {
    expect(joinTools(['read', 'hc_manage_all'], ['read', 'grep'])).toEqual({
      kept: ['read'],
      dropped: ['hc_manage_all'],
      unused: ['grep'],
    })
  })

  it('skips the join without a tools field', () => {
    expect(joinTools(undefined, ['read', 'grep'])).toEqual({ kept: ['read', 'grep'], dropped: [], unused: [] })
    expect(joinTools([], ['read'])).toEqual({ kept: ['read'], dropped: [], unused: [] })
  })

  it('treats * as the whole profile', () => {
    expect(joinTools(['*'], ['read', 'grep'])).toEqual({ kept: ['read', 'grep'], dropped: [], unused: [] })
  })
})
