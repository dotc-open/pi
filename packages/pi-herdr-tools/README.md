# @rjac/pi-herdr-tools

Pi extension exposing [herdr-core](https://herdr.dev) (`hc`) to the agent: dispatch sub-agents that
are **visible in Herdr** instead of hidden child processes, watch them, steer them, and clean up
after them.

The surface is four tools, split by **scope** — the terminals this session started, or everything —
and by **observe** or **manage**, so lockdown can grant one and withhold the other. The
session's-own pair is enforced in code by one shared pre-flight (`src/target.ts`); the everything
pair is what lockdown is for.

Every tool runs `hc` through `pi.exec` with a verbatim argv — no shell, no string interpolation.
Terminal targets are validated to the forms `hc` takes — an id (`t3`), a name (`review`), or
`machine/t7` — `--lines` is a bounded integer, and output is capped. A missing binary or a failed
call returns `isError` carrying the CLI's own error, never a silent success.

Facts the tools are built on, all taken from `hc --skill` (the herdr-core manual): `hc run` is
**foreground by default** — it streams the program's screen and blocks up to 180 s — so agents and
background programs always pass `--bg`; `<t>` accepts names as well as ids, and core ids are not
decimal (`t1z`); `hc read --lines n` reads `n` lines of _history beside_ the visible screen (`0` is
the screen alone); a `blocked` terminal refuses `hc send` unless `--force`; `hc send --wait` resolves
readiness itself and reports `not_started` rather than dropping the message.

## Tools

| Tool                  | Class    | Wraps                                                  |
| --------------------- | -------- | ------------------------------------------------------ |
| `hc_skill`            | observe  | `hc --skill` — the herdr-core manual                   |
| `hc_observe_subagent` | observe  | `ls`/`read`/`wait` on this session's terminals         |
| `hc_observe_all`      | observe  | `ls`/`read`/`wait` on every terminal herdr-core runs   |
| `hc_manage_subagent`  | manage   | `send`/`kill`/`rm` on this session's terminals         |
| `hc_manage_all`       | manage   | `send`/`kill`/`rm` on every terminal herdr-core runs   |
| `hc_agent`            | dispatch | `hc run -- pi …` + `hc send` + status wait + `hc read` |
| `hc_run`              | dispatch | `hc run --json [--cwd dir] [--label k=v] -- <program>` |

## Scope: four tools, two axes

The observe and manage verbs are not separate tools any more. They are split by **what they may
reach**, so a lockdown level can grant one scope and withhold the other:

|                                    | this session's own children | anything         |
| ---------------------------------- | --------------------------- | ---------------- |
| **observe** (`ls`, `read`, `wait`) | `hc_observe_subagent`       | `hc_observe_all` |
| **manage** (`send`, `kill`, `rm`)  | `hc_manage_subagent`        | `hc_manage_all`  |

- Each tool takes an `action`. `read`/`wait` need an `address`; `wait` takes `timeoutMs` and `read`
  takes `lines`; `send` needs `text`; `kill`/`rm` need only the `address`. `ls` takes `all` to
  include finished terminals — a terminal that exited or was killed drops out of the live listing
  but stays readable by address until `rm`.
- The `*_subagent` pair is gated: only terminals **this session started** are reachable. `ls` filters
  its listing and says how many terminals it left out, without naming them.
- The `*_all` pair is deliberately ungated, and is therefore the pair to set `block` in lockdown if
  the agent should never touch the person's own work. In this repository both are `block`.

Two independent signals say "this session started it"; either is enough:

1. the address this session recorded when `hc run` returned it (`hc_agent` and `hc_run` both record,
   and `hc_manage_subagent`'s `rm` forgets);
2. the `parent` herdr-core records for a terminal started with `hc run`, compared against this
   terminal's own `$HC_TERMINAL_ID`.

The recorded set is exact but empty after a session reload; the `parent` field is durable but is the
core's mapping. With neither signal — including a session with no `$HC_TERMINAL_ID` — nothing is
reachable: the gate fails closed, and the refusal names what herdr-core reports as the starter.

`kill` ends a terminal and its tree; hc keeps the record readable, so `rm` removes it once its last
screen is no longer needed — the manual's `hc kill <t>` then `hc rm <t>`.

Gotcha worth knowing: the scope covers the _agent_, not the CLI. `hc` itself still lists everything,
so a person (or a program outside these tools) sees the full picture.

## `hc_agent` vs `subagent`

Both dispatch the same agent definitions (`.pi/agents/*.md`, nearest ancestor; `~/.pi/agent/agents`, user)
with the same frontmatter (`name`, `description`, `tools`, `model`, `thinkingLevel`), the same modes
(single `agent`+`task`, `tasks`, `chain` with `{previous}`), the same caps (8 parallel tasks,
4 concurrent, 10 collapsed items, 50 KiB per task) and the same trust prompt for project-local agents
when the project is untrusted.

The difference is the child:

- **`subagent`** spawns `pi --mode json -p --no-session` with `node:child_process`: invisible,
  unreachable, and parsed from JSON messages.
- **`hc_agent`** starts an interactive `pi` with `hc run --bg`, delivers the task with
  `hc send --wait` (which waits for readiness instead of dropping it into a booting TUI), waits on
  the status herdr-core reports, then reads the answer off the screen. Herdr records the calling
  terminal as the child's `parent`, so the child shows under that terminal's tab, can be peeked at or
  given a pane, and can be steered — by the parent with `hc_manage_subagent`'s `send`, or by the person
  typing into it. The child is a `lockdownSubagent`, so its own manage tools are blocked: the sentinel
  on its screen is its only result channel.

`hc_agent` appends two instructions to the agent's system prompt: print the final answer between
`<<<HERDR_RESULT>>>` and `<<<END>>>`, and say plainly when blocked on a question. Result extraction
reads that sentinel and falls back to the last non-empty lines of the screen. A `blocked` child ends
the wait immediately and is reported as needing input, with its address.

### Child cleanup

The child stays running after `hc_agent` returns, so the parent can follow up with
`hc_manage_subagent` `send` within the same run.

- **Safe-kill sweep**: when the parent's run settles (Pi's `agent_settled`), every child this session
  started that is idle/done and that no person used is ended with `hc kill` then `hc rm`. Skipped:
  `working` or `blocked` children (re-checked at the next settle), `error` children and ones that
  failed delivery or timed out (their screen holds the reason), and children a person used.
- **How "a person used it" is told**: herdr-core's `turn` counter goes up each time the status leaves
  `working`. The parent records the turn of each of its own sends (`hc send --json`); a turn past the
  one the parent's last run ended on means someone else ran one. Any doubt (a missing turn, an
  unparsable result) counts as used, so the child is kept.
- The `hc_agent` result shows `interrupted by person: yes/no` per child, and ends with a
  follow-up/auto-close line for a child the sweep will close.
- **Deliberate end**: `hc_manage_subagent` `kill` then `rm` still ends any of this session's children
  at any time, unguarded.
- **People**: a child a person used is never auto-closed; close it with `/quit` in its tab (the next
  sweep forgets its record).
- **Known misses** (both keep the child or miss a person): a person steering or pressing Escape inside
  a parent-run turn adds no turn, so it is not seen; a session reload empties the ledger and spawned
  set, so every existing child is outside the sweep and kept.
- The sweep is best-effort: failures keep the child and never surface in the session.

`subagent` is unchanged and stays the right tool for pure context isolation with no visible terminal,
and for sessions outside Herdr.

## Lockdown

The tool split is the permission boundary, now along scope as well as class. The session's-own pair is
safe by construction (the gate in `src/target.ts`), so it can be `allow`; the `*_all` pair is what
the person grants deliberately. The levels below are what this repository ships: the agent's own
children are workable, and the person's own terminals are out of reach entirely. `hc_agent` is `allow`/`block`, matching
`subagent`, so a dispatched child cannot fan out.

Recommended `.pi/settings.json`:

```json
{
  "lockdown": {
    "customTools": {
      "hc_skill": "allow",
      "hc_agent": "allow",
      "hc_run": "warn",
      "hc_observe_subagent": "allow",
      "hc_manage_subagent": "allow",
      "hc_observe_all": "block",
      "hc_manage_all": "block"
    }
  },
  "lockdownSubagent": {
    "customTools": {
      "hc_skill": "allow",
      "hc_agent": "block",
      "hc_run": "block",
      "hc_observe_subagent": "allow",
      "hc_manage_subagent": "block",
      "hc_observe_all": "block",
      "hc_manage_all": "block"
    }
  }
}
```

Set `hc_observe_all`/`hc_manage_all` to `warn` instead of `block` to keep the broad capability behind
a per-call prompt. `hc_run` stays `warn`: it starts a program, which is a different (and
allowlist-bounded) kind of reach.

Names go in `customTools`, never `defaultTools`: `defaultTools` is a closed enum of the six built-ins.
A name missing from a profile is not activated, and an unknown custom tool defaults to `warn`, which is
a hard block without a UI — the failure mode is "the tool does not exist", not "the tool is unrestricted".

### `herdrTools.programs`

`hc_run` starts only allowlisted programs, modelled on `runNpmScript.validScripts`. Absent or empty
means it starts nothing:

```json
{ "herdrTools": { "programs": ["pi --help", "zsh"] } }
```

Each entry is whitespace-separated argv tokens — no shell syntax, no quoting. `hc_run` is still an
escape hatch once allowlisted: a listed program can do anything the person could.

### Restrictions travel with the child

`hc_agent` always passes `--lockdown-subagent` in the child's argv (never relying on the environment
reaching the child through `hc run`) and refuses to dispatch when the settings resolved for the child's
`cwd` have no `packages` entry that loads pi-lockdown. The check reads settings, not the child, so it
cannot prove the profile was applied — the live checks in the RFC are what confirm the behaviour.

### The child's environment is herdr-core's, not this process's

`hc run` starts the child from herdr-core, which builds its environment from the login session
("the caller's identity is not forwarded" in the manual). A child therefore does **not** inherit
anything this Pi process holds only in its own environment — API keys exported in the shell that
launched Pi, `NODE_OPTIONS=--use-system-ca` or `NODE_EXTRA_CA_CERTS` for a self-signed chain, a proxy
setting. `subagent` children are unaffected because they are spawned with `{...process.env}`.

The symptom is a child that starts, reports `idle` with `turn: 0`, and never advances: its screen
says `No API key found for <provider>` or `self-signed certificate in certificate chain`. `hc_agent`
returns that screen on a delivery failure, which is where the real reason is.

### Forwarding environment variables: `herdrTools.childEnv`

`hc_agent` and `hc_run` can carry named variables across by prefixing the program with `env`, which
`hc run` starts without a shell: `hc run -- env NODE_OPTIONS=… <program>`. `env` execs in place, so
the program is still the terminal's own process and keeps its status and reports.

```json
{ "herdrTools": { "childEnv": ["NODE_OPTIONS", "PLATFORM_AI_API_KEY*"] } }
```

- Each entry is an env **name**, optionally ending in `*` to take every variable with that prefix.
- Absent means a TLS/proxy default (`NODE_EXTRA_CA_CERTS`, `NODE_OPTIONS`, `SSL_CERT_FILE`,
  `SSL_CERT_DIR`, `HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`, `ALL_PROXY`); an explicit list replaces
  it, and `[]` forwards nothing. Names with no value are skipped.
- **The values become part of the terminal's recorded `argv`**, which `hc ls --json` and `hc get`
  expose, and which `ps` can see. So the default is paths and host names. Add a credential name only
  deliberately, and prefer `pi`'s own credential store (`/login`, which the child reads as a file)
  when you can.
- Nothing is forwarded on Windows, where `env` is not available.

## The two-list tool join

A dispatched child's usable tools are the **inner join** of two lists that both drop unknown names
silently:

1. the definition's `tools:`, passed as `--tools`, which constrains what is **registered**;
2. the child's `lockdownSubagent` (or `lockdown`) profile, `defaultTools` + `customTools`, which
   selects from that registry.

A definition with no `tools:` field skips the join: `--tools` is not passed, so the profile alone
decides. `hc_agent` reports the join in its result details, names any requested tool the profile drops,
and names profile tools the definition did not request.

## Settings keys read

- `herdrTools.programs` — the `hc_run` allowlist.
- the child's `packages`, `lockdownSubagent` and `lockdown` — for the pre-dispatch check and the join.
