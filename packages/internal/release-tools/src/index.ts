import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'

import { createGitHub } from './github.ts'
import { packagePattern, ReleaseTools, shaPattern, versionPattern } from './release.ts'

const name = Type.String({
  pattern: packagePattern,
  maxLength: 80,
  description: 'Unscoped @rjac package name, e.g. pi-lockdown.',
})
const version = Type.String({
  pattern: versionPattern,
  maxLength: 80,
  description: 'Stable major.minor.patch version.',
})
const sha = Type.String({
  pattern: shaPattern,
  description: 'Exact 40-character SHA from the read-only inspection tool.',
})
const pr = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER, description: 'Release PR number.' })
const packageVersion = Type.Object({ name, version })
const result = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
  details: value,
})
const tools = (signal?: AbortSignal) => new ReleaseTools(createGitHub(signal))

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: 'release_inspect',
    label: 'Inspect release package',
    description: 'Read an @rjac package version, tags and current remote develop SHA in rizvanJacob/rjac-pi.',
    annotations: { readOnlyHint: true },
    parameters: Type.Object({ name }),
    async execute(_id, params, signal) {
      return result(await tools(signal).inspect(params.name))
    },
  })
  pi.registerTool({
    name: 'release_prepare',
    label: 'Prepare release branch',
    description:
      'Create release/<package>/<version> remotely with exactly one version-only bump commit based on inspected develop. No local checkout, shell or lifecycle scripts.',
    parameters: Type.Object({
      name,
      bump: Type.Union([Type.Literal('major'), Type.Literal('minor'), Type.Literal('patch')]),
      expectedDevelopSha: sha,
    }),
    async execute(_id, params, signal) {
      return result(await tools(signal).prepare(params.name, params.bump, params.expectedDevelopSha))
    },
  })
  pi.registerTool({
    name: 'release_open_pr',
    label: 'Open release PR',
    description:
      'Open or return the existing version-only release PR targeting develop, with the README release title.',
    parameters: packageVersion,
    async execute(_id, params, signal) {
      return result(await tools(signal).openPr(params.name, params.version))
    },
  })
  pi.registerTool({
    name: 'release_pr_status',
    label: 'Inspect release PR',
    description:
      'Inspect a release PR, reviews, exact head SHA, and latest CI results. Wait for passing CI and human approval before merging.',
    annotations: { readOnlyHint: true },
    parameters: Type.Object({ pr }),
    async execute(_id, params, signal) {
      return result(await tools(signal).prStatus(params.pr))
    },
  })
  pi.registerTool({
    name: 'release_merge_pr',
    label: 'Merge release PR',
    description:
      'Merge a version-only release PR into develop with a merge commit, provided its inspected head is unchanged and CI passes. Requires human approval; never bypass branch protection.',
    parameters: Type.Object({ pr, expectedHeadSha: sha }),
    async execute(_id, params, signal, _update, ctx) {
      // Keep the README's human approval requirement even if an operator allows this tool in Lockdown.
      if (
        !ctx.hasUI ||
        !(await ctx.ui.confirm(
          'Merge release PR?',
          `Merge PR #${params.pr} at ${params.expectedHeadSha} into develop with a merge commit?`,
        ))
      ) {
        throw new Error('Release merge requires interactive human approval.')
      }
      return result(await tools(signal).mergePr(params.pr, params.expectedHeadSha))
    },
  })
  pi.registerTool({
    name: 'release_tag',
    label: 'Create annotated release tag',
    description:
      'Create only <package>@<version>, on the verified release PR merge commit, or on inspected develop for an initial release with no earlier package tags. Never moves an existing tag.',
    parameters: Type.Object({
      name,
      version,
      target: Type.Union([
        Type.Object({ initial: Type.Literal(true), developSha: sha }),
        Type.Object({ initial: Type.Literal(false), pr }),
      ]),
    }),
    async execute(_id, params, signal) {
      return result(await tools(signal).tag(params.name, params.version, params.target))
    },
  })
  pi.registerTool({
    name: 'release_publish',
    label: 'Publish GitHub release',
    description:
      'Publish a GitHub release with generated release notes from the existing verified annotated tag. This triggers the npm staging workflow; it does not approve or directly publish on npm.',
    parameters: packageVersion,
    async execute(_id, params, signal) {
      return result(await tools(signal).publish(params.name, params.version))
    },
  })
  pi.registerTool({
    name: 'release_status',
    label: 'Inspect release CI',
    description:
      'Check whether a release exists and whether the matching publish workflow succeeded. Report the manual npm 2FA approval link; never assume a missing run succeeded.',
    annotations: { readOnlyHint: true },
    parameters: packageVersion,
    async execute(_id, params, signal) {
      return result(await tools(signal).status(params.name, params.version))
    },
  })
}
