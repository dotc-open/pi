/**
 * JSON tools Extension
 *
 * Registers `json_read` (values) and `json_keys` (key names only) for JSON
 * files. Both take a dot-path `query` where `*` fans out over array items /
 * object values, e.g. "cases.*.meta.eval.scores.*.score".
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  type ExtensionAPI,
  type ExtensionToolContext,
  truncateHead,
} from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'

const MISSING = Symbol('missing')

type Prune = { maxDepth?: number; maxStringChars?: number }

// Walks the dot path. Missing paths inside a `*` are dropped.
function select(node: unknown, segs: string[], keys?: boolean): unknown {
  const [seg, ...rest] = segs
  if (seg === undefined) {
    if (!keys) return node
    if (Array.isArray(node)) return `[${node.length} items]`
    return node !== null && typeof node === 'object' ? Object.keys(node) : node
  }
  if (node === null || typeof node !== 'object') return MISSING
  if (seg === '*') {
    return (Array.isArray(node) ? node : Object.values(node))
      .map((v) => select(v, rest, keys))
      .filter((v) => v !== MISSING)
  }
  return seg in node ? select((node as Record<string, unknown>)[seg], rest, keys) : MISSING
}

function prune(v: unknown, o: Prune, depth = 0): unknown {
  if (typeof v === 'string') {
    const n = o.maxStringChars
    return n !== undefined && v.length > n ? `${v.slice(0, n)}… [${v.length - n} chars cut]` : v
  }
  if (v === null || typeof v !== 'object') return v
  const collapse = o.maxDepth !== undefined && depth >= o.maxDepth
  if (Array.isArray(v)) {
    return collapse ? `[${v.length} items]` : v.map((x) => prune(x, o, depth + 1))
  }
  if (collapse) return `{…${Object.keys(v).length} keys}`
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, prune(x, o, depth + 1)]))
}

function errorResult(message: string) {
  return {
    content: [{ type: 'text' as const, text: message }],
    details: {},
    isError: true,
  }
}

const pathParam = Type.String({
  description: 'Path to the JSON file (.jsonl/.ndjson are read as an array of lines)',
})
const queryParam = Type.Optional(
  Type.String({
    description:
      'Dot path, e.g. "a.b.0.c". `*` fans out over array items / object values and returns an array of matches.',
  }),
)

export default function (pi: ExtensionAPI) {
  async function run(
    ctx: ExtensionToolContext,
    params: Prune & { path: string; query?: string },
    keys: boolean,
    signal?: AbortSignal,
  ) {
    // Nested read (1 line, result discarded, not in transcript) so lockdown's
    // tool_call read restrictions apply to this path.
    const probe = await ctx.executeTool('read', { path: params.path, limit: 1 }, signal ? { signal } : {})
    if (probe.isError) {
      const text = probe.result.content.map((c) => (c.type === 'text' ? c.text : '')).join('')
      return errorResult(text || `Cannot read ${params.path}`)
    }
    let data: unknown
    const cwd = ctx.cwd
    try {
      const raw = await readFile(resolve(cwd, params.path), 'utf8')
      data = /\.(jsonl|ndjson)$/i.test(params.path)
        ? raw
            .split('\n')
            .map((line, i) => [i + 1, line.trim()] as const)
            .filter(([, line]) => line)
            .map(([n, line]) => {
              try {
                return JSON.parse(line) as unknown
              } catch (e) {
                throw new Error(`line ${n}: ${(e as Error).message}`, { cause: e })
              }
            })
        : JSON.parse(raw)
    } catch (e) {
      return errorResult(`Failed to read JSON: ${(e as Error).message}`)
    }
    data = select(data, params.query?.split('.').filter(Boolean) ?? [], keys)
    if (data === MISSING) {
      return errorResult(`Query "${params.query}" not found.`)
    }
    const t = truncateHead(JSON.stringify(prune(data, params), null, 2) ?? 'undefined', {
      maxBytes: DEFAULT_MAX_BYTES,
      maxLines: DEFAULT_MAX_LINES,
    })
    const text = t.truncated
      ? `${t.content}\n\n[Truncated: ${t.outputLines} of ${t.totalLines} lines; narrow with \`query\`, \`maxDepth\` or \`maxStringChars\`]`
      : t.content
    return { content: [{ type: 'text' as const, text }], details: {} }
  }

  pi.registerTool({
    name: 'json_read',
    label: 'JSON read',
    description:
      'Read a JSON file, pretty-printed. Use `query` (dot path, `*` wildcard) to select values, `maxDepth` to collapse deep nodes to "{…N keys}" / "[N items]", and `maxStringChars` to cut long strings with a "[N chars cut]" marker.',
    promptSnippet: 'Read a JSON file or a subtree/projection of it',
    annotations: { readOnlyHint: true },
    parameters: Type.Object({
      path: pathParam,
      query: queryParam,
      maxDepth: Type.Optional(Type.Integer({ minimum: 0 })),
      maxStringChars: Type.Optional(Type.Integer({ minimum: 0 })),
    }),
    execute: (_id, params, signal, _update, ctx) => run(ctx, params, false, signal),
  })

  pi.registerTool({
    name: 'json_keys',
    label: 'JSON keys',
    description:
      'List the keys of the object(s) selected by `query` without their values (arrays show as "[N items]"). Use it to discover field names before json_read.',
    promptSnippet: 'List the keys of an object in a JSON file',
    annotations: { readOnlyHint: true },
    parameters: Type.Object({ path: pathParam, query: queryParam }),
    execute: (_id, params, signal, _update, ctx) => run(ctx, params, true, signal),
  })
}
