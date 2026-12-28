---
name: rebrand-upstream-package
description: Converts a package synced from the upstream (DOTC) fork into an R Jacob package - renames the @dotc scope to @rjac, resets the version to 0.1.0 and sets the author. Use only when the user asks to take over, fork or rebrand an upstream package.
---

# Rebrand Upstream Package

## Objective

Take one package in `/packages` that originates from upstream and make it an `@rjac` package. Do it once per package, only when the user asks. Never touch packages the user did not name.

## Task

### 1. Confirm scope

- Identify the package directory (e.g. `packages/pi-core`). If the user has not named one, ask.
- Run `git status`. Do not proceed on a dirty tree containing unrelated changes.
- STOP if the current branch is `develop`, `main` or `upstream`. Ask the user to create a feature branch first (e.g. `chore/rebrand-<pkg>`), and do not edit anything until they have. The `upstream` branch must stay a clean mirror.
- If the package is already `@rjac/*`, stop and tell the user.

### 2. Edit the package's `package.json`

Change only these fields:

- `name`: `@dotc/<pkg>` → `@rjac/<pkg>`
- `version`: set to `0.1.0`
- `author`: set to `"R Jacob"`

### 3. Do NOT touch dependencies

Leave `dependencies`, `devDependencies` and `peerDependencies` as they are. Change one only if it is itself a `@dotc/*` package that has been rebranded to `@rjac/*`. Check by grepping `packages/*/package.json` for the old name:

- If another package depends on `@dotc/<pkg>` via `workspace:*`, rename that dependency key to `@rjac/<pkg>` so the workspace still resolves. Change nothing else about it.
- External dependencies (e.g. `@earendil-works/*`, `typebox`, `eslint`) are never edited.
- If the rebranded package depends on another `@dotc/*` package that has not been rebranded, leave it and mention it to the user.

### 4. Update references to the old package name

Grep the repo, excluding `node_modules`, `dist` and `.git`, for `@dotc/<pkg>` and update references to the renamed package only:

- `README.md` (root) package table and commands
- The package's own `README.md` (title, `pi install npm:@rjac/<pkg>`, `--filter @rjac/<pkg>` commands)
- Other package docs, `.pi/settings.json` and `.github/workflows/*` `--filter` flags
- Do not edit historical docs in `plans/`, `rfc/` and `prd/`. They record what was true at the time.

Leave other `@dotc/*` packages, the "DOTC" branding in unrelated text, and `CHANGELOG` history unchanged.

### 5. Check the lockfile

pnpm keys workspace packages by path, so a plain rename normally leaves `pnpm-lock.yaml` unchanged. Grep it for the old name. Run `pnpm install` only if it appears (e.g. a renamed workspace dependency), then check that the lockfile diff only contains that rename. If other entries changed, revert them and investigate.

### 6. Verify

- `git grep -n "@dotc/<pkg>"` returns nothing outside `plans/`, `rfc/` and `prd/`.
- `git diff` shows no dependency version changes.
- Use the `subagent` tool with the `code-quality-checker` subagent to run the code quality checks.

### 7. Hand over

- Summarise the changed files and anything you left untouched (e.g. another unrebranded `@dotc/*` dependency).
- Remind the user that the first publish needs the `@rjac` npm scope, an `NPM_TOKEN` in the `npm` GitHub environment, and the release tag `<pkg>@0.1.0`. See the root `README.md` release steps.
- Follow the repo commit rules: stage only this step's files, propose a Conventional Commit such as `chore: rebrand pi-core to @rjac`, and wait for approval.
