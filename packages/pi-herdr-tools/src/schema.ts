/**
 * TypeBox parameter schemas for the herdr tools.
 */

import { Type } from 'typebox'

import {
  ADDRESS_PATTERN,
  MAX_PARALLEL_TASKS,
  MAX_READ_LINES,
  READ_LINES,
  THINKING_LEVELS,
  WAIT_TIMEOUT_MS,
} from './constants'

const AddressSchema = Type.String({
  pattern: ADDRESS_PATTERN.source,
  description: 'Terminal target as `hc` takes one: an id from `hc ls` (`t3`), a name (`review`), or `vps/t7`.',
})

const ObserveActionSchema = Type.Union([Type.Literal('ls'), Type.Literal('read'), Type.Literal('wait')], {
  description: 'ls lists terminals; read reads one screen; wait poll until one settles.',
})

const ManageActionSchema = Type.Union([Type.Literal('send'), Type.Literal('kill'), Type.Literal('rm')], {
  description: 'send types text in; kill ends a terminal and its tree; rm removes its record.',
})

/** `hc_observe_*`: one action at a time; `address` is required for `read` and `wait`. */
export const ObserveParams = Type.Object({
  action: ObserveActionSchema,
  address: Type.Optional(AddressSchema),
  all: Type.Optional(
    Type.Boolean({
      default: false,
      description:
        'For `ls`: include terminals that have finished, not just live ones. A killed terminal stays readable by ' +
        'address until a `rm` action removes it, and would otherwise not appear in the listing.',
    }),
  ),
  lines: Type.Optional(
    Type.Integer({
      minimum: 0,
      maximum: MAX_READ_LINES,
      default: READ_LINES,
      description:
        `For \`read\`: lines of history (0-${MAX_READ_LINES}). The visible screen always comes back; ` +
        '0 reads only the screen.',
    }),
  ),
  timeoutMs: Type.Optional(
    Type.Integer({
      minimum: 1_000,
      maximum: WAIT_TIMEOUT_MS,
      default: WAIT_TIMEOUT_MS,
      description: 'For `wait`: how long to wait for the agent to settle, in milliseconds.',
    }),
  ),
})

/** `hc_manage_*`: `address` on every action; `text` is required for `send`. */
export const ManageParams = Type.Object({
  action: ManageActionSchema,
  address: AddressSchema,
  text: Type.Optional(
    Type.String({ description: 'For `send`: text typed into the terminal, as if the user typed it.' }),
  ),
})

export const RunParams = Type.Object({
  program: Type.String({
    description: 'A program named in the `herdrTools.programs` allowlist. An absent or empty allowlist starts nothing.',
  }),
  cwd: Type.Optional(Type.String({ description: 'Working directory for the new terminal.' })),
  labels: Type.Optional(
    Type.Record(Type.String(), Type.String(), {
      description: 'Labels to attach to the terminal, e.g. {"herdr.tab": "t1"}.',
    }),
  ),
})

const TaskItem = Type.Object({
  agent: Type.String({ description: 'Name of the agent to invoke' }),
  task: Type.String({ description: 'Task to delegate to the agent' }),
  cwd: Type.Optional(Type.String({ description: 'Working directory for the agent process' })),
})

const ChainItem = Type.Object({
  agent: Type.String({ description: 'Name of the agent to invoke' }),
  task: Type.String({ description: 'Task with optional {previous} placeholder for prior output' }),
  cwd: Type.Optional(Type.String({ description: 'Working directory for the agent process' })),
})

const AgentScopeSchema = Type.Union([Type.Literal('user'), Type.Literal('project'), Type.Literal('both')], {
  description: 'Which agent directories to use. Default: "project". Use "both" to include project-local agents.',
  default: 'project',
})

const ThinkingLevelSchema = Type.Union(
  THINKING_LEVELS.map((level) => Type.Literal(level)),
  {
    description:
      'Thinking level shared by all dispatched agents. Overrides agent definitions; when omitted, use the agent definition or child Pi startup settings.',
  },
)

export const AgentParams = Type.Object({
  agent: Type.Optional(Type.String({ description: 'Name of the agent to invoke (for single mode)' })),
  task: Type.Optional(Type.String({ description: 'Task to delegate (for single mode)' })),
  tasks: Type.Optional(
    Type.Array(TaskItem, {
      maxItems: MAX_PARALLEL_TASKS,
      description: `Array of {agent, task} for parallel execution (max ${MAX_PARALLEL_TASKS}).`,
    }),
  ),
  chain: Type.Optional(Type.Array(ChainItem, { description: 'Array of {agent, task} for sequential execution' })),
  thinkingLevel: Type.Optional(ThinkingLevelSchema),
  agentScope: Type.Optional(AgentScopeSchema),
  confirmProjectAgents: Type.Optional(
    Type.Boolean({ description: 'Prompt before running project-local agents. Default: true.', default: true }),
  ),
  cwd: Type.Optional(Type.String({ description: 'Working directory for the agent process (single mode)' })),
})
