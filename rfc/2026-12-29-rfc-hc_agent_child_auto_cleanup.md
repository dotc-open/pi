# `hc_agent` children clean up after themselves

_Status: Draft — 2026-12-29_

## Problem Context

`hc_agent` (`packages/pi-herdr-tools/src/tools/agent.ts`) starts each child as an interactive `pi` in a herdr-core terminal (`hc run --bg --json --no-notify … -- pi … --lockdown-subagent`, `agent.ts:270-310`). It sends the task with `hc send --wait` (`deliverTask`, `agent.ts:230-255`), polls `hc ls --json` until the status is no longer `working` (`waitForSettle`, `agent.ts:186-207`), then reads the answer off the screen (`extractResult`, `hc.ts:87-101`).

After that, nothing ends the child. Every child terminal stays open as an idle `pi` until someone runs `hc_manage_subagent` `kill` and `rm` (`control.ts:50`, `:63`) or closes the tab. A session that dispatches a few scouts ends up with a sidebar full of stale tabs; this session needed manual cleanup of `t47` and `t4d`.

Most children are never touched by the person, and those should disappear on their own. Children a person stepped into are worth keeping, and the person closes them with Pi's `/quit` when done.

Why now: `hc_agent` has just been switched on in this repo (`.pi/settings.json`), so every dispatch now leaves a tab behind.

## Goals

- A child that finishes its work with no person stepping in is ended and its record removed, with no action from the person.
- A child that a person interrupted is never ended by the parent.
- The parent still gets the child's full answer every time. Cleanup must never cost the result.

## Who can talk to a child

| When                     | Who           | How                                                                                      | Person?                        |
| ------------------------ | ------------- | ---------------------------------------------------------------------------------------- | ------------------------------ |
| Dispatch                 | parent        | `hc_agent` sends `Task: <task>` (`agent.ts:240`)                                         | no                             |
| After `hc_agent` returns | parent        | `hc_manage_subagent` `send`: a follow-up, or an answer to `blocked` (`control.ts:29-34`) | no                             |
| Any time                 | person        | types into the tab                                                                       | **yes**                        |
| Any time                 | person        | presses Escape (run ends `Operation aborted`)                                            | **yes**                        |
| Any time                 | another agent | `hc_manage_all` `send` (blocked in this repo)                                            | no, but not this parent either |

The parent can dispatch, review, send clarifications and send more, all with no person involved. "Any input after the task" therefore does not mean "a person interrupted". The parent has to tell its own input apart from everyone else's.

## Requirements

### Functional requirements

- **FR1**: A child counts as **interrupted by a person** if it ran a turn the parent did not start.
- **FR2**: Interruption is measured from herdr-core state, not reported by any model.
- **FR3**: The parent's own sends (task, follow-ups, answers to `blocked`) never count as an interruption.
- **FR4**: When the parent's turn ends (Pi's `agent_settled`), the extension safe-kills every child of this session that is idle and was not interrupted. The parent makes no tool call for this, and it does not have to remember. The check runs at that moment, so it also covers input that arrived after the last review. Children still `working` or `blocked` are left for the next turn's end.
- **FR5**: `hc_agent`'s result tells the parent, for each child, whether it was interrupted. It also says the parent may follow up with `hc_manage_subagent` `send` during this turn, and that otherwise the child is closed automatically when the turn ends.
- **FR6**: Children that settle `error`, time out or fail delivery are not ended automatically. Their screen is where the reason is (as with `t47`'s missing API key).
- **FR7**: No new slash command. A person ends a child with `/quit`.
- **FR8**: `forgetSpawned` is called for any terminal removed, keeping `ownership.ts`'s set accurate.
- **FR9**: The parent's deliberate `kill` and `rm` stay as they are, so the parent can always end a child on purpose.

### Non-functional requirements

- **NFR1**: The change is confined to `pi-herdr-tools`. No new dependency and no change to `pi-lockdown`.
- **NFR2**: The child runs no new code and writes nothing new.
- **NFR3**: Fails safe. Whenever the check cannot be made (`hc get` fails, a turn is missing, the record of sends is lost on reload), the child counts as interrupted and is kept.
- **NFR4**: All `hc` calls go through the existing `runHc` with a verbatim argv (no shell).
- **NFR5**: Verification follows the repo convention: quality checks via `code-quality-checker`, unit tests for the turn check, then a reload handover and live `hc_agent` calls.

## Facts that shape the design

- **herdr-core counts turns.** `Terminal.turn`: "Goes up each time the status leaves `working`" (`hc schema`, `components.schemas.Terminal`). `hc get <t> --json` returns it.
- **Every send reports its turn.** `SendResult.turn`: "The turn when the text went in." With `wait`, `SendResult.wait.turn` is the turn its run ended on (`hc schema`, `SendResult`, `WaitResult`).
- **A person's runs raise `turn` too.** Live test on `t4j`, 2026-12-29:
  - the parent sent twice (the task, one follow-up);
  - the person then typed several prompts and aborted one with Escape;
  - `hc get t4j --json` reported `"turn":7`.

  Turns beyond the parent's own sends are visible.

- **herdr-core does not expose who typed.** The schema has no person-input field on `Terminal`. `WaitResult.from` ("null when a person sent it") covers only messages to the _waiter_, here the parent, not input to the child. `events.subscribe` has no input event.
- **`hc send` messages are tagged; typed input is not.** On `t4j`'s screen, both parent messages appear as `<hc from="t41">…</hc>`; the person's prompts appear bare. This is a second measured signal, available from the child's screen or transcript (see Option 2).
- **No session-file reading needed.** The turn check uses only `hc get`, so file permissions, a different `HOME` under herdr-core, and remote machines (`vps/t7`) do not matter.

## Options

### Option 1: Turn ledger (parent-only)

- **Ledger.** For each child address, the parent keeps `lastTurn`: the turn its own most recent send ended on.
  - `deliverTask` and `hc_manage_subagent` `send` run `hc send --json` and read the turns from `SendResult`.
  - A send that went in at `SendResult.turn` greater than the previous `lastTurn` means someone else ran a turn in between, so the child is marked interrupted.
  - After each of the parent's own runs settles, `lastTurn` is set to the turn it ended on. For `deliverTask` this comes from `wait.turn`. `hc_manage_subagent` `send` does not wait, so it sets `lastTurn = SendResult.turn + 1`, the turn its run will end on (to verify, item 1).
  - A fresh child's baseline turn is read with `hc get` before the task goes in. A task that goes in later than the baseline means a person typed first.
  - A child that times out, fails delivery or settles `error` is marked kept (FR6).
- **Check.** `wasInterrupted` is a pure function over the ledger and the current `Terminal.turn` from `hc get`. It returns true if:
  - the child was already marked interrupted; or
  - the current turn is greater than `lastTurn`; or
  - any value is missing (NFR3).
- **Reporting.** `hc_agent` runs the check after reading each result and adds `interrupted by person: yes/no`. It also adds the follow-up and auto-close note (FR5).
- **Ending.** A safe-kill sweep runs on the parent's `agent_settled` event. For each spawned child, it re-runs the check, then runs `hc kill`, `hc rm` and `forgetSpawned` (FR4, FR8). It covers only the addresses in `spawnedTerminals()`. It skips children that are `working`, `blocked` or `error`, children that were interrupted or marked kept, and children whose check fails. A gone record only gets `forgetSpawned`. The sweep never throws. `kill` and `rm` are unchanged (FR9).

Pros:

- One `hc get` per check.
- No files, no child code, works for remote children.

Cons:

- **A person can act inside a run the parent started, and turns miss it.** Escape during the parent's run, or a message typed while the child is working that Pi folds into the current run, adds no extra turn.
- The ledger and the spawned set are in memory. After a parent reload, older children are outside the sweep and are kept.

### Option 2: Tag check on the child's input

The child, or the parent reading the child's screen or transcript, treats any user input not wrapped in `<hc from="…">` as a person's.

Pros: it catches typing during the parent's run.

Cons:

- Screen reads are lossy: `hc read` warned `incomplete: older output may be missing` on `t4j`.
- The transcript needs the session-file lookup and permissions that Option 1 avoids.
- It still misses an Escape with no typed text.

### Option 3: Child self-reports interruption

Rejected earlier: the field would be the child model's guess (fails FR2).

## Proposed Solution

**Option 1.** It meets FR1–FR9 with one `hc get` per check and no child code (NFR2). It sidesteps every file-access problem raised in review, and it fails safe (NFR3).

Tradeoffs accepted:

- **Interruptions within a parent-started run are missed.** If a person presses Escape on, or steers, a run the parent started, and doesn't send a separate prompt, the turn count does not move. The end-of-turn sweep would close that tab. The parent still reviews the answer first, and an aborted answer usually lacks the result sentinel. If this proves real, add Option 2's tag check against the transcript as a second signal. The `<hc from=` prefix makes that check need no ledger at all.
- **Follow-ups only within the parent's turn.** The sweep closes clean children when the parent's turn ends. A later turn has to dispatch a fresh child. The result text tells the parent this. Add a `keep` flag later if a real need appears.
- **A lost ledger keeps children.** After a parent reload, older children are no longer swept. The person closes them with `/quit`, or the parent does with a deliberate `kill`.
- **`/quit` leaves a finished record.** It stays readable in `hc ls --all` until `hc rm`, which the parent's `rm` clears.
- **Parent-aborted dispatch.** If the parent's tool call is aborted or times out, the child lingers, as today. herdr-core still ends children with their parent terminal.

### Shape of the change

- **`ownership.ts`:** `recordBaseline`, `recordSend`, `recordSettled`, `markKept`, `turnState`; all cleared with `forgetSpawned`.
- **`interruption.ts` (new):** pure `wasInterrupted(state, currentTurn)` and `sweepDecision(record, state)`, with `interruption.test.ts`.
- **`hc.ts`:** `readTurn` / `extractSendResult` helpers for the JSON shapes.
- **`tools/agent.ts`:**
  - `deliverTask` reads `SendResult` and records turns;
  - run the check after `extractResult`;
  - add the result to `DispatchResult` and `renderResults`.
- **`tools/control.ts`:** `send` uses `--json` and records turns. `kill` and `rm` are unchanged.
- **`sweep.ts` (new):** the `agent_settled` safe-kill sweep, registered in `index.ts`.
- **`README.md`:** document the turn check, the end-of-turn sweep, and `/quit` for the person.

### To verify before building

1. **Turn arithmetic.** On a fresh child, read `turn` before and after dispatch settles. Then confirm three things:
   - one parent follow-up raises it by exactly one;
   - one person prompt raises it by exactly one;
   - a `blocked` stop and its answer raise it as expected.

   `t4j` shows the direction but not the exact steps.

2. **`hc send --wait --json` output.** It should carry `turn` and `wait.turn` as the schema says. `deliverTask` currently sniffs stdout for `not_started` text (`agent.ts:242`).
3. **Retries and compaction.** Does Pi leaving `working` for an auto-retry or compaction raise `turn` with no input? If so, it reads as interrupted and the child is kept: safe, but noisy.
4. **Tab closing.** Does Herdr close the tab when a child's program exits after `/quit`, or only when the record is removed?

## Decisions

- **Signal:** herdr-core's `turn` counter against a parent-side record of its own sends. No transcript or screen parsing.
- **No `/end`:** Pi's `/quit` is how a person ends a child.
- **No `end` action:** cleanup is automatic, at the end of the parent's turn (`agent_settled`). The parent is told the deadline in the result text, but cleanup does not depend on it obeying. Rejected alternatives:
  - the parent ends each child itself, which needs the parent to remember;
  - an idle timeout, which needs an arbitrary N.
- **Fallback, if needed later:** the `<hc from="…">` tag check on the child's transcript.
