/**
 * Shared constants for the herdr tools.
 */

export const SETTINGS_KEY = 'herdrTools'

export const HC_SKILL = 'hc_skill'
export const HC_AGENT = 'hc_agent'
export const HC_RUN = 'hc_run'

/**
 * Four tools, split by what they may reach rather than by verb, so lockdown's per-tool levels
 * express the scope: `*_subagent` stays inside what this session started, `*_all` reaches
 * anything the person has running. Each takes an `action`.
 */
export const HC_OBSERVE_SUBAGENT = 'hc_observe_subagent'
export const HC_MANAGE_SUBAGENT = 'hc_manage_subagent'
export const HC_OBSERVE_ALL = 'hc_observe_all'
export const HC_MANAGE_ALL = 'hc_manage_all'

/** herdr-core sets this in a terminal's environment to that terminal's own address. */
export const TERMINAL_ID_VAR = 'HC_TERMINAL_ID'

/**
 * A terminal target as `hc` accepts one: a core id (`t3`), a name (`review`), or a
 * machine-qualified one (`vps/t7`). One token, no spaces, at most one machine prefix.
 */
export const ADDRESS_PATTERN = /^(?:[A-Za-z0-9._-]+\/)?[A-Za-z0-9._-]+$/

/** `hc`'s exit code for `blocked`; the only case `hc send` refuses without `--force`. */
export const BLOCKED_EXIT_CODE = 9

/** `hc send --wait` reports this when the terminal has not begun its first turn. */
export const NOT_STARTED_MARKER = 'not_started'

/** The `env` binary `hc run` uses as a prefix; absent on Windows, where nothing is forwarded. */
export const ENV_BINARY = process.platform === 'win32' ? undefined : '/usr/bin/env'

export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

export type ThinkingLevel = (typeof THINKING_LEVELS)[number]

export const RESULT_START = '<<<HERDR_RESULT>>>'
export const RESULT_END = '<<<END>>>'
export const FALLBACK_RESULT_LINES = 30

/** Lines read from a terminal screen; also the window searched for the result sentinel. */
export const READ_LINES = 200
export const MAX_READ_LINES = 1000

export const MAX_PARALLEL_TASKS = 8
export const MAX_CONCURRENCY = 4
export const COLLAPSED_ITEM_COUNT = 10
export const PER_TASK_OUTPUT_CAP = 50 * 1024

export const WAIT_TIMEOUT_MS = 600_000
export const WAIT_POLL_MS = 2_000
export const DISPATCH_TIMEOUT_MS = 600_000

/** How long to wait for a fresh child to report any status, i.e. for its `pi` to be up. */
export const READY_TIMEOUT_MS = 60_000
export const READY_POLL_MS = 2_000

/** Delivery attempts before giving up; each is preceded by a readiness wait. */
export const DELIVERY_ATTEMPTS = 3

/**
 * Env names forwarded to `hc run` children by default: TLS and proxy plumbing, which a child
 * started by herdr-core does not inherit from this process. A name ending in `*` matches every
 * variable with that prefix. The assignments land in the terminal record's `argv`, so the default
 * is paths and host names, never credentials — key names go in `herdrTools.childEnv` deliberately.
 */
export const DEFAULT_CHILD_ENV = [
  'NODE_EXTRA_CA_CERTS',
  'NODE_OPTIONS',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'ALL_PROXY',
]
