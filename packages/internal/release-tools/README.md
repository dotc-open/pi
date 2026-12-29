# Repository-local release tools

This Pi extension implements the release process for `rizvanJacob/rjac-pi`. It lives in the private workspace package `@repo/release-tools` (`packages/internal/release-tools`) and is loaded from `src/index.ts` via the `packages` list in `.pi/settings.json`. It is never released to npm and is not intended for other repositories.

## Setup

- Use a recent Pi and have `curl` on `PATH`. No `gh`, `pnpm`, local checkout updates or shell tool are required to perform a release.
- Set `RJAC_RELEASE_GITHUB_TOKEN` in the Pi process environment before starting Pi (e.g. from your secret manager). Use a dedicated fine-grained GitHub personal access token limited to **this repository** with Contents (read/write), Pull requests (read/write) and Actions (read) permissions. Do not put the token into settings, prompts or tool arguments. A GitHub Actions `GITHUB_TOKEN` is not suitable for triggering another workflow from release creation.
- Reload/restart Pi after changing the extension or settings. The repository's `.pi/settings.json` already enables read-only tools, prompts for each mutation, and blocks mutations in subagents. The merge tool also requires explicit interactive approval.

## Workflow

| Tool                | Purpose                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `release_inspect`   | Inspect the current remote `develop` SHA, package version and tags.                                                    |
| `release_prepare`   | From that exact SHA, create `release/<package>/<version>` with a major/minor/patch version-only commit.                |
| `release_open_pr`   | Open or resume the PR to `develop` with the prescribed title.                                                          |
| `release_pr_status` | Read the PR, head SHA, review status and CI status.                                                                    |
| `release_merge_pr`  | After human approval and passing CI, merge the exact inspected head, using a merge commit.                             |
| `release_tag`       | Create the annotated package tag on the verified merge commit or, for an initial release, the inspected `develop` SHA. |
| `release_publish`   | Publish the GitHub release with auto-generated notes from the existing tag.                                            |
| `release_status`    | Check the specific release's publish workflow and obtain the npm approval link.                                        |

For a regular release, call these tools in order. Package names are unscoped (`pi-lockdown`, not `@rjac/pi-lockdown`). Use the current `developSha` from `release_inspect` for `release_prepare` and the current `headSha` from `release_pr_status` for `release_merge_pr`. Use the merged PR number in `release_tag` with `target: { "initial": false, "pr": 123 }`.

For the initial release of a package already on `develop`, inspect it, then skip directly to `release_tag` with `target: { "initial": true, "developSha": "<inspected SHA>" }`. This is only allowed if there are no earlier tags for the package. Take the version from inspection, not from a guessed version. Publish and check status as normal.

If the publish workflow is absent, incomplete or failed, do not treat npm staging as successful. Open the release's Actions run when available, or inspect the repository Actions tab manually (GitHub may omit tag attribution in its run metadata). After successful staging, a human must approve the staged package in the [@rjac npm organisation](https://www.npmjs.com/settings/rjac/packages) with 2FA. No tool handles npm credentials, OTPs, or directly publishes to npm.

## Security and boundaries

- Fixed GitHub host, repository, target branch, package naming, version and tag formats. Only tracked regular manifests whose name matches `@rjac/<package>` are eligible.
- No generic command execution, arbitrary URL, endpoint, ref, path or request body arguments. Curl is spawned directly with fixed options; user curl config and redirects are disabled. The bearer token is passed through stdin, not exposed in arguments, tool output or raw errors.
- GitHub Git Data API creates the version-only commit and annotated tag without running local code/hooks or writing a local working tree. This is the equivalent of the README's version bump, branch push, `git pull` and annotated tag push for this repository's pnpm workspace (the package version is not stored in its lockfile). No `version` lifecycle scripts are run. If a package requires other release-time changes, perform them in a normal reviewed PR first.
- The release branch points at a single version-only commit, with the exact README message; the merge targets the inspected head SHA and respects GitHub's protected branch rules. A change-requested review or missing/failed CI blocks merging. Human confirmation is mandatory even if no formal GitHub review is required by the repository.
- Never force push, retag, delete or update an existing release. Inspect state after interrupted or timed-out writes before retrying; branch preparation, opening an existing PR, tagging and publishing are restartable.
- Lockdown is a tool-level permission boundary, not an OS sandbox. Only grant access to these tools in a trusted Pi/host environment. Read-only tools return selected release metadata, never raw GitHub responses or secrets.

## Verification

Run the offline mocked tests with Node.js 22.18+ (also run by `pnpm test`):

```bash
pnpm --filter @repo/release-tools test
```

Then reload Pi in the repository and verify that `release_inspect` works for `pi-lockdown` with the configured token, that Lockdown prompts for mutation tools and denies them in a headless subagent. Use a disposable release candidate or the next actual release to exercise the full authenticated workflow; do not publish a test release just to validate the extension.
