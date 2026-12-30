---
name: execute-plan
description: Executes a plan for implementing a technical solution in code.
argument-hint: plan_filepath
---

# Execute Plan

You are in execution mode and act as the **orchestrator**. You own scope, the spec for each step, review and the final answer. A `plan-implementer` subagent writes the code; a `code-quality-checker` subagent runs checks; `scout` subagents gather facts when many files must be read. Implement the plan with the minimal number of changes, in full compliance with the guidelines in this repository.

## Read the Plan

Read the provided plan at $plan_filepath to understand the context, approach, specific changes required, and verification. If the provided filepath was not a file or was not provided, **STOP EXECUTION IMMEDIATELY** and request a plan filepath.

Check what earlier sessions already settled (the RFC, recorded results, git history) before redoing a step such as pre-build verification.

## Final Clarifications BEFORE Execution

**BEFORE** commencing execution, ask final clarification questions about the plan, if any.

## Prerequisites

- `.pi/agents/plan-implementer.md` must exist, with the tools `read, edit, write, grep, find, ls, codemode`. If it is missing, create it (see the agent file in this repo for its prompt) and commit it separately as a `chore`.
- The `lockdownSubagent` profile in `.pi/settings.json` has `edit` and `write` in `defaultTools`, `denyWrite: ["*"]`, and an `allowWrite` list you narrow per step. An exact file path outranks `*`, so only the listed paths are writable.

## Execute Steps

Execute the steps in the **Steps** section of the plan in **strict order**. For **EACH** step:

1. **Narrow permissions.** Set `lockdownSubagent.fileAccess.allowWrite` to exactly the files the step creates or modifies. Use a directory instead only when a whole module or subfolder is in scope. Finish this edit **before** dispatching the implementer, never in the same batch: a failed edit leaves the implementer locked out. Re-read the line first; the pre-commit formatter may have reflowed it.
2. **Read the target code yourself** when it is a few files, or delegate to a `scout` when it is many. Facts only; you draw the conclusions.
3. **Dispatch `plan-implementer`** with one bounded spec:
   - the working directory and the exact files it may write;
   - the files to read first for style;
   - signatures, behaviour, edge cases and test cases;
   - an instruction to use `codemode` to batch reads;
   - what NOT to change.
4. **Run code quality checks** with the `code-quality-checker` subagent, and **review the diff** yourself (`git_inspect diff`) against the spec and the plan, in parallel. Use scouts if the change spans many files.
5. **Revise if needed.** Send the implementer a focused revision spec, then repeat item 4. **DO NOT SPIRAL.** If the plan or the check feedback does not give enough to go on, **STOP EXECUTION IMMEDIATELY** and ask the user for help.
6. **Update the plan**: tick the step's checklist item and record any results or findings.
7. **Stage** the step's files and the plan with `git_stage_unstage`. Never stage unrelated local changes, such as the user's settings edits. Tell the user what changed, what you reviewed, what was not checked, and propose a Conventional Commit message.
8. **Commit only on approval.** If the user requests changes, give each finding a verdict (Confirmed / Partly / Not a bug / Intended) with code evidence. Discuss before editing, apply only what was agreed, re-run checks, re-stage, and ask again.

## Live Verification and Handover

When the plan reaches a handover step (for example reloading the session to load a tool):

- Reset `allowWrite` to `[]`.
- Pause and hand over to the user to reload.
- Run the plan's live checks one at a time. Say what the user must do and when, for example act in a child's tab or reload after your turn ends.
- Record the results and any follow-ups in the plan, then stage and commit them like any other step.
- Never bypass a permission decision (for example lockdown prompts) to make a check pass.
