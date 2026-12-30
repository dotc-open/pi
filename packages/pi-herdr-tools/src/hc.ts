/**
 * The single `hc` entry point: one shell-free `pi.exec` call per CLI invocation, plus the
 * small parsers every tool shares (addresses, JSON, ANSI, result extraction).
 */

import type { ExecResult, ExtensionAPI } from '@earendil-works/pi-coding-agent'

import {
  ADDRESS_PATTERN,
  ENV_BINARY,
  FALLBACK_RESULT_LINES,
  PER_TASK_OUTPUT_CAP,
  RESULT_END,
  RESULT_START,
} from './constants'

export interface HcRunOptions {
  cwd?: string | undefined
  signal?: AbortSignal | undefined
  timeout?: number | undefined
}

/**
 * Run `hc` with a verbatim argv. Never throws: a missing binary becomes a failed result, so
 * every caller reports `isError` with a message instead of a silent success.
 */
export async function runHc(pi: ExtensionAPI, args: string[], options: HcRunOptions = {}): Promise<ExecResult> {
  const execOptions: { cwd?: string; signal?: AbortSignal; timeout?: number } = {}
  if (options.cwd !== undefined) execOptions.cwd = options.cwd
  if (options.signal !== undefined) execOptions.signal = options.signal
  if (options.timeout !== undefined) execOptions.timeout = options.timeout

  try {
    return await pi.exec('hc', args, execOptions)
  } catch (error) {
    return {
      stdout: '',
      stderr: error instanceof Error ? error.message : String(error),
      code: -1,
      killed: false,
    }
  }
}

export function isValidAddress(address: string): boolean {
  return ADDRESS_PATTERN.test(address)
}

/** A tool result carrying text; shares one shape so every tool returns the same contract. */
export function textResult<TDetails>(
  text: string,
  details: TDetails,
): { content: { type: 'text'; text: string }[]; details: TDetails } {
  return { content: [{ type: 'text', text }], details }
}

export function errorResult<TDetails>(
  text: string,
  details: TDetails,
): { content: { type: 'text'; text: string }[]; details: TDetails; isError: true } {
  return { ...textResult(text, details), isError: true }
}

/** CLI stderr, else stdout, else the caller's fallback. Used for every failed `hc` call. */
export function failureText(result: ExecResult, fallback: string): string {
  const detail = [result.stderr.trim(), result.stdout.trim()].filter(Boolean).join('\n')
  if (detail) return detail
  return `${fallback} (exit code ${result.code}${result.killed ? ', killed' : ''}).`
}

export function truncate(text: string, cap: number = PER_TASK_OUTPUT_CAP): string {
  if (text.length <= cap) return text
  return `${text.slice(0, cap)}\n... [truncated ${text.length - cap} characters]`
}

/* eslint-disable no-control-regex -- ANSI escapes are control characters by definition */
export function stripAnsi(text: string): string {
  return text
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    .replace(/\u001b\[[0-9;?]*[@-~]/g, '')
    .replace(/\u001b[()][A-Za-z0-9]/g, '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
}
/* eslint-enable no-control-regex */

/** The sentinel block a dispatched agent prints, else the last non-empty lines of the screen. */
export function extractResult(text: string): string {
  const clean = stripAnsi(text)
  const start = clean.lastIndexOf(RESULT_START)
  if (start !== -1) {
    const body = clean.slice(start + RESULT_START.length)
    const end = body.indexOf(RESULT_END)
    return truncate((end === -1 ? body : body.slice(0, end)).trim())
  }

  const lines = clean
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
  return truncate(lines.slice(-FALLBACK_RESULT_LINES).join('\n'))
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

export function parseJson(stdout: string): unknown {
  const trimmed = stdout.trim()
  if (!trimmed) return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    return undefined
  }
}

export function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' ? value : undefined
}

/** Read a top-level string, or the `name`/`key` of the object some fields use (`program`). */
export function readLabel(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  if (typeof value === 'string') return value
  const nested = asRecord(value)
  if (!nested) return undefined
  return readString(nested, 'name') ?? readString(nested, 'key')
}

/** Turns from `hc send --json`: when the text went in, and with `--wait` the turn that run ended on. */
export interface SendTurns {
  turn?: number | undefined
  waitTurn?: number | undefined
  notStarted?: boolean | undefined
}

/** A record's `turn`, only if it is a non-negative integer. */
export function readTurn(record: Record<string, unknown> | undefined): number | undefined {
  const turn = record?.turn
  return typeof turn === 'number' && Number.isInteger(turn) && turn >= 0 ? turn : undefined
}

/** Parse `hc send --json` stdout; malformed or missing fields are left undefined. */
export function extractSendResult(stdout: string): SendTurns {
  const record = asRecord(parseJson(stdout))
  if (!record) return {}
  const wait = asRecord(record.wait)
  return {
    turn: readTurn(record),
    waitTurn: readTurn(wait),
    notStarted: wait ? wait.reason === 'not_started' : undefined,
  }
}

const TERMINAL_KEYS = ['terminals', 'items', 'list', 'data']

/** `hc ls --json` records: an array, or an array under one of the wrapper keys. */
export function extractTerminals(stdout: string): Record<string, unknown>[] {
  const records = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value) ? value.map(asRecord).filter((record): record is Record<string, unknown> => !!record) : []

  const parsed = parseJson(stdout)
  if (Array.isArray(parsed)) return records(parsed)

  const wrapper = asRecord(parsed)
  if (!wrapper) return []
  for (const key of TERMINAL_KEYS) {
    const found = records(wrapper[key])
    if (found.length > 0) return found
  }
  return []
}

/** The address `hc run --json` reported, else the first terminal id in its output. */
export function extractAddress(stdout: string): string | undefined {
  const record = asRecord(parseJson(stdout))
  if (record) {
    for (const key of ['address', 'terminal', 'id']) {
      const value = readString(record, key)
      if (value) return value
    }
    for (const key of ['terminal', 'result', 'data']) {
      const nested = asRecord(record[key])
      if (!nested) continue
      for (const inner of ['address', 'terminal', 'id']) {
        const value = readString(nested, inner)
        if (value) return value
      }
    }
  }

  const match = /(?:[A-Za-z0-9._-]+\/)?t\d+/.exec(stdout)
  return match ? match[0] : undefined
}

/**
 * A no-shell `env NAME=VALUE …` prefix for a program `hc` is about to start. `env` execs in place,
 * so the program stays the terminal's own process and keeps its status and reports. Only the
 * listed names are forwarded, a trailing `*` takes every variable with that prefix, and unset or
 * empty values are skipped. The assignments become part of the terminal's recorded `argv`, so
 * prefer paths and host names over credentials.
 */
export function envPrefix(names: string[], env: Record<string, string | undefined> = process.env): string[] {
  if (ENV_BINARY === undefined) return []

  const wanted = new Set<string>()
  for (const name of names) {
    if (name.endsWith('*')) {
      const prefix = name.slice(0, -1)
      for (const key of Object.keys(env)) if (key.startsWith(prefix)) wanted.add(key)
    } else {
      wanted.add(name)
    }
  }

  const assignments = [...wanted]
    .sort()
    .map((name) => ({ name, value: env[name] }))
    .filter(
      (entry): entry is { name: string; value: string } => typeof entry.value === 'string' && entry.value.length > 0,
    )
    .map((entry) => `${entry.name}=${entry.value}`)

  return assignments.length > 0 ? [ENV_BINARY, ...assignments] : []
}

/** The program argv for `hc run`, with the forwarded environment in front when there is any. */
export function withEnv(
  command: string,
  args: string[],
  names: string[],
  env: Record<string, string | undefined> = process.env,
): string[] {
  const prefix = envPrefix(names, env)
  return prefix.length > 0 ? [...prefix, command, ...args] : [command, ...args]
}

/** Cancellable delay; rejects when the tool call is aborted. */
export function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Aborted'))
      return
    }
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new Error('Aborted'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
