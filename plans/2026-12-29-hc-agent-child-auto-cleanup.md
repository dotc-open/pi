# Plan: `hc_agent` child auto-cleanup

RFC: `rfc/2026-12-29-rfc-hc_agent_child_auto_cleanup.md` (Option 1, turn ledger). All work in `packages/pi-herdr-tools`.

Summary:

- There is no new action. `kill` and `rm` are unchanged, so the parent can always end a child on purpose (FR9).
- An automatic **safe kill** runs when the parent's turn settles (Pi's `agent_settled`). At that point the parent has no more follow-ups to send.
- It ends every idle child of this session that no person used (FR4).

## Context

`hc_agent` leaves every child as an idle `pi` tab. Children only the parent used should disappear on their own, without the parent having to remember. Children a person stepped into must never be closed this way; the person closes those with `/quit`. The signal is herdr-core's `Terminal.turn` compared against a parent-side ledger of the parent's own sends. Fails safe: any doubt means "interrupted", so the child is kept.

## Approach

- **Ledger** in `ownership.ts`, per spawned address: `{ lastTurn?: number, interrupted: boolean, kept: boolean }`. It is cleared by `forgetSpawned`. A reload loses it along with the spawned set, so older children fall outside the sweep and are kept, which fails safe.
- **Recording parent sends** (every send uses `hc send --json`):
  - `deliverTask` reads the fresh child's baseline turn with `hc get` before the first send. It sends with `--wait`, and `wait.turn` becomes `lastTurn`.
  - `hc_manage_subagent` `send` doesn't wait. A send whose `turn` is greater than `lastTurn` marks the child interrupted. Then `lastTurn = turn + 1`: the turn the follow-up's run will end on. Step 0 confirms the +1.
  - Both the normal and the `--force` path record the send.
  - `runDispatch` calls `markKept` on delivery failure, timeout and `error` (FR6), so a later sweep never kills them.
- **Check:** pure `wasInterrupted(state, currentTurn)`. It is true if the child is already marked, if `currentTurn > lastTurn`, or if any value is missing.
- **Safe-kill sweep** on `pi.on('agent_settled')`:
  - For each address in `spawnedTerminals()`, read status and `turn`. Use one `hc ls --json` if it carries `turn` (checked in step 0), else `hc get` per child.
  - If the record is gone, call `forgetSpawned`.
  - If the status is `working` or `blocked`, skip it. A pending follow-up or question means the parent isn't done, and the next settle re-checks it.
  - If the status is `error`, skip it (FR6: its screen holds the reason).
  - If the child was interrupted or marked kept, skip it: the person closes it with `/quit`.
  - Otherwise run `hc kill`, `hc rm`, then `forgetSpawned`. Failures are swallowed and the child is kept. The sweep never throws, and it is best-effort, with no UI.
- **`hc_agent` report:** each child shows `interrupted by person: yes/no`. A child that is idle and not interrupted (not `blocked`, not `error`, not kept) also gets this line at the end of its result:

  > Follow up with `hc_manage_subagent` `send` if you need more from `<address>`. Otherwise it is closed automatically when your turn ends, unless a person has used it.

  The `hc_agent` and `hc_manage_subagent` descriptions say the same.

- **Deliberate `kill` / `rm`:** unchanged and unguarded. `rm` already calls `forgetSpawned`.

## Files to modify

- `src/interruption.ts` (new) + `src/interruption.test.ts`: `wasInterrupted` plus a pure `sweepDecision(record, ledgerState)` returning `'kill' | 'skip' | 'forget'`.
- `src/ownership.ts` (+ `ownership.test.ts`): `recordBaseline`, `recordSend`, `recordSettled`, `markKept`, `turnState`. `forgetSpawned` clears the entry.
- `src/hc.ts` (+ `hc.test.ts`): `extractSendResult(stdout)` returns `{ turn?, waitTurn?, notStarted? }`. `readTurn(record)`.
- `src/tools/agent.ts`: `deliverTask` records the baseline and turns, and the failure paths call `markKept`. The check result and the follow-up line are added to `DispatchResult` and `renderResults`, and the description is updated.
- `src/tools/control.ts`: `sendText` uses `--json` and records the send. The `hc_manage_subagent` description mentions the end-of-turn close.
- `src/sweep.ts` (new): the `agent_settled` handler that runs the sweep, registered in `src/index.ts`.
- `README.md`.

No changes to `schema.ts`.

## Reuse

- `runHc`, `parseJson`, `extractTerminals`, `readString`, `failureText` in `hc.ts`.
- `spawnedTerminals`, `forgetSpawned` in `ownership.ts`.
- The `kill`/`rm` argv from `killTerminal` / `removeTerminal` in `control.ts`.
- Pi's `agent_settled` event (`docs/extensions.md:663-690`). It is final and fires once Pi won't continue on its own.

## Steps

> After **EACH STEP**: run code quality checks (via the `code-quality-checker` subagent: lint:fix, format:fix, check-types), then commit. The commit includes plan-file updates (mark steps done).

- [x] 0. **Pre-build verification**. Dispatch a throwaway child and check:
  - The `hc send --wait --json` and `hc send --json` shapes, and how `not_started` appears.
  - Whether `hc ls --json` records include `turn`.
  - `hc get --json` `turn` at each point below:
    - when fresh;
    - after dispatch;
    - after one parent follow-up (confirm the +1);
    - after one person prompt (you type it);
    - across a `blocked` stop and its `--force` answer.
  - Whether `hc send --wait` returns when the run ends or when it starts (decides if `wait.turn` is the end turn).
  - Whether a retry or compaction bumps `turn`.
  - Whether the tab closes on `kill` plus `rm`.

  Record the results here and adjust the parsers if needed.

  Results (from `hc schema`, `/tmp/hc-schema.json`, herdr-core 0.1.23, and the RFC's `t4j` live test):
  - `SendResult`: `{ turn (required), started?, status?, wait?: WaitResult | null }`. `WaitResult`: `{ terminal, ended, reason, turn, status?, ... }`; `not_started` is `wait.reason`.
  - `hc ls --json` is `ListResult.terminals: Terminal[]`, and `Terminal.turn` (default 0) is present, so the sweep uses one `hc ls --json`.
  - `turn` goes up each time the status leaves `working`; a person's runs raise it too (`t4j`).
  - Still unverified live (fail safe either way, checked in step 8): the exact +1 per follow-up, retry/compaction bumps, tab closing on `kill` + `rm`.

- [x] 1. `interruption.ts` + tests. `wasInterrupted` cases: equal turns, higher turn, missing values, already marked. `sweepDecision` cases: each status, interrupted, gone.
- [x] 2. `hc.ts` parsers + tests with fixture JSON, including malformed output.
- [x] 3. `ownership.ts` ledger + tests.
- [x] 4. `agent.ts`:
  - read the baseline turn;
  - record the delivery (keep the `not_started` handling, with the text sniff as fallback);
  - `markKept` on the failure paths;
  - the report line and the follow-up line;
  - the description.
- [x] 5. `control.ts`: `send` records turns; update the description.
- [x] 6. `sweep.ts` + registration in `index.ts`.
- [x] 7. `README.md`:
  - the safe-kill sweep and when it runs;
  - deliberate `kill`;
  - `/quit` for people;
  - known misses: Escape or steering inside a parent run; a reload keeps every existing child.
- [x] 8. **Handover to the user**: reload the session, then run the live checks below.

  Live results (2026-12-29): checks 1-7 passed.
  - 1, 2, 6: untouched child plus two follow-ups was safe-killed at settle (confirms the +1 per follow-up).
  - 3: a person's prompt mid-run kept the child; `/quit` then `rm` cleared it.
  - 4: a child `blocked` on a lockdown prompt is kept. `hc send --force` cannot answer a lockdown menu (it needs keys), which is intended: the parent must not answer permission prompts. The person answers or `/quit`s.
  - 5: an `error` child is kept with its screen; deliberate `kill` + `rm` ends it. A `rm` straight after `kill` can fail with `live` (kill not finished yet).
  - 7: after a reload an idle child is outside the sweep and kept; deliberate `kill` + `rm` still works via `parent`.
  - Follow-ups, fixed: single-mode `hc_agent` failure text now includes the child's screen and address (`f98403d`); the sweep waits for a killed child to exit before `rm` (`9ad3ded`).
  - Herdr closes the child's tab on `kill` + `rm` (confirmed by the user). Unit tests: 70 passed in `pi-herdr-tools`.

## Verification

- Unit: `interruption.test.ts`, `hc.test.ts`, `ownership.test.ts`, with types, lint and format via `code-quality-checker`.
- Live, after reload:
  1. Untouched `hc_agent` scout. The result says `interrupted by person: no`. When the parent's turn ends, `hc ls --all` no longer lists it.
  2. Within one parent run, dispatch, then two `send` follow-ups. The child stays alive until the parent's run settles, then it is safe-killed.
  3. Dispatch, then the user types a prompt in the child tab. After the parent settles, the child is kept. `/quit` closes it, and a deliberate `rm` clears the record.
  4. A child left `blocked` at the parent's settle is kept. Answer it in the next parent run; after that run settles, the child is safe-killed.
  5. A child with a bad API key (`error`) is kept after the parent's turn ends, and its screen is returned. A deliberate `kill` still works.
  6. The `hc_agent` result ends with the follow-up/auto-close line.
  7. Reload the parent with a child alive. The next settle keeps it, because it is outside the sweep. A deliberate `kill` still works.

## Decisions

- Boundary: the end of the parent's run (`agent_settled`). Follow-ups are possible only within that run. A later run dispatches a fresh child. Add a `keep` flag only if a real need appears.
- The parent is told the deadline in the result text. Cleanup does not depend on it obeying.
