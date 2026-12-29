import { type GitHub, repository } from './github.ts'

const develop = 'develop'
const npmApproval = 'https://www.npmjs.com/settings/rjac/packages'
export const packagePattern = '^pi-[a-z0-9]+(?:-[a-z0-9]+)*$'
export const versionPattern = '^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$'
export const shaPattern = '^[a-f0-9]{40}$'
export type Bump = 'major' | 'minor' | 'patch'

type Ref = { ref: string; object: { type: string; sha: string } }
type Commit = { sha: string; message: string; tree: { sha: string }; parents: { sha: string }[] }
type Tree = { sha: string; truncated: boolean; tree: { path: string; mode: string; type: string; sha: string }[] }
type Blob = { encoding: string; content: string }
type Manifest = { name: string; version: string; [key: string]: unknown }
type Pull = {
  number: number
  title: string
  state: string
  draft: boolean
  merged: boolean
  merge_commit_sha: string | null
  html_url: string
  head: { sha: string; ref: string; repo: { full_name: string } | null }
  base: { ref: string; repo: { full_name: string } | null }
}
type Run = {
  id: number
  head_sha: string
  head_branch: string | null
  status: string
  conclusion: string | null
  html_url: string
  created_at: string
}
type Runs = { total_count: number; workflow_runs: Run[] }
type Review = { user: { login: string } | null; state: string; submitted_at: string }
type Tag = { tag: string; message: string; object: { type: string; sha: string } }
type Release = { tag_name: string; draft: boolean; prerelease: boolean; html_url: string; published_at: string | null }
type Comparison = { status: string; files?: { filename: string; status: string }[] }

const encode = encodeURIComponent
function check(value: string, pattern: string, label: string, max = 80) {
  if (typeof value !== 'string' || value.length > max || /\s/.test(value) || !new RegExp(pattern).test(value))
    throw new Error(`Invalid ${label}.`)
  return value
}
export const packageName = (value: string) => check(value, packagePattern, 'package name')
export const version = (value: string) => {
  check(value, versionPattern, 'stable version')
  if (value.split('.').some((part) => !Number.isSafeInteger(Number(part))))
    throw new Error('Version exceeds safe integer range.')
  return value
}
export const sha = (value: string) => check(value, shaPattern, 'commit SHA', 40)
export const prNumber = (value: number) => {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('Invalid PR number.')
  return value
}
export function bumpVersion(current: string, bump: Bump): string {
  version(current)
  const [major = 0, minor = 0, patch = 0] = current.split('.').map(Number)
  switch (bump) {
    case 'major':
      return version(`${major + 1}.0.0`)
    case 'minor':
      return version(`${major}.${minor + 1}.0`)
    case 'patch':
      return version(`${major}.${minor}.${patch + 1}`)
    default:
      throw new Error('Invalid version bump.')
  }
}
function manifestPath(name: string) {
  return `packages/${packageName(name)}/package.json`
}
function releaseBranch(name: string, v: string) {
  return `release/${packageName(name)}/${version(v)}`
}
function releaseTag(name: string, v: string) {
  return `${packageName(name)}@${version(v)}`
}
function releaseTitle(name: string, v: string) {
  return `chore(release): ${releaseTag(name, v)}`
}
function bumpMessage(name: string, v: string) {
  return `chore: bump ${packageName(name)} to ${version(v)}`
}
function branchPath(branch: string) {
  return `/git/ref/heads/${branch.split('/').map(encode).join('/')}`
}
function tagPath(tag: string) {
  return `/git/ref/tags/${encode(tag)}`
}
function runInfo(run: Run) {
  return { id: run.id, status: run.status, conclusion: run.conclusion, url: run.html_url }
}
function parseReleaseBranch(branch: string) {
  const parts = branch.split('/')
  if (parts.length !== 3 || parts[0] !== 'release') throw new Error('Not a release branch.')
  return { name: packageName(parts[1] ?? ''), v: version(parts[2] ?? '') }
}
function readManifest(blob: Blob, name: string): Manifest {
  if (blob.encoding !== 'base64') throw new Error('Unexpected package manifest encoding.')
  const parsed = JSON.parse(Buffer.from(blob.content, 'base64').toString('utf8')) as Manifest
  if (!parsed || parsed.name !== `@rjac/${packageName(name)}`)
    throw new Error('Only @rjac packages in their matching package directory can be released.')
  version(parsed.version)
  return parsed
}

export class ReleaseTools {
  private readonly api: GitHub

  constructor(api: GitHub) {
    this.api = api
  }

  private async commit(id: string) {
    return this.api.get<Commit>(`/git/commits/${sha(id)}`)
  }
  private async developHead() {
    return sha((await this.api.get<Ref>(branchPath(develop))).object.sha)
  }
  private async manifest(name: string, id: string) {
    const commit = await this.commit(id)
    const tree = await this.api.get<Tree>(`/git/trees/${sha(commit.tree.sha)}?recursive=1`)
    if (tree.truncated) throw new Error('Repository tree truncated; refusing to release.')
    const entry = tree.tree.find((item) => item.path === manifestPath(name))
    if (!entry || entry.type !== 'blob' || entry.mode !== '100644')
      throw new Error('Package manifest must be a tracked regular file.')
    const blob = await this.api.get<Blob>(`/git/blobs/${sha(entry.sha)}`)
    return { commit, manifest: readManifest(blob, name), blobSha: entry.sha }
  }
  private async ancestor(id: string) {
    const head = await this.developHead()
    if (head === id) return
    const comparison = await this.api.get<Comparison>(`/compare/${sha(id)}...${head}`)
    if (comparison.status !== 'ahead' && comparison.status !== 'identical') throw new Error('Commit is not on develop.')
  }
  private async checkVersion(name: string, v: string, id: string) {
    if ((await this.manifest(name, id)).manifest.version !== version(v))
      throw new Error('Package version does not match release tag.')
  }
  private async tagTarget(tag: string) {
    const ref = await this.api.optional<Ref>(tagPath(tag))
    if (!ref) return null
    if (ref.object.type !== 'tag') throw new Error('Existing tag is not annotated. Refusing to overwrite it.')
    const object = await this.api.get<Tag>(`/git/tags/${sha(ref.object.sha)}`)
    if (object.tag !== tag || object.object.type !== 'commit') throw new Error('Unexpected annotated tag target.')
    return sha(object.object.sha)
  }
  private async checkBump(name: string, v: string, id: string) {
    const current = await this.manifest(name, id)
    if (
      current.manifest.version !== v ||
      current.commit.parents.length !== 1 ||
      current.commit.message !== bumpMessage(name, v)
    )
      throw new Error('Release branch must have one version bump commit.')
    const parent = sha(current.commit.parents[0]!.sha)
    await this.ancestor(parent)
    const previous = await this.manifest(name, parent)
    const expected = { ...previous.manifest, version: v }
    if (
      !(['major', 'minor', 'patch'] as const).some((bump) => bumpVersion(previous.manifest.version, bump) === v) ||
      JSON.stringify(current.manifest) !== JSON.stringify(expected)
    ) {
      throw new Error('Release commit must change only the stable package version by major/minor/patch.')
    }
    const diff = await this.api.get<Comparison>(`/compare/${parent}...${sha(id)}`)
    if (
      diff.files?.length !== 1 ||
      diff.files[0]?.filename !== manifestPath(name) ||
      diff.files[0]?.status !== 'modified'
    ) {
      throw new Error('Release commit must modify only its package manifest.')
    }
  }
  private async getPull(number: number) {
    const pull = await this.api.get<Pull>(`/pulls/${prNumber(number)}`)
    const { name, v } = parseReleaseBranch(pull.head.ref)
    if (
      pull.base.ref !== develop ||
      pull.base.repo?.full_name.toLowerCase() !== repository.toLowerCase() ||
      pull.head.repo?.full_name.toLowerCase() !== repository.toLowerCase() ||
      pull.title !== releaseTitle(name, v)
    ) {
      throw new Error('Not a release PR in this repository targeting develop.')
    }
    return { pull, name, v }
  }
  private async ci(id: string) {
    const events = ['push', 'pull_request']
    const latest = await Promise.all(
      events.map(async (event) => {
        const runs = await this.api.get<Runs>(
          `/actions/workflows/ci.yml/runs?head_sha=${sha(id)}&event=${event}&per_page=100`,
        )
        if (runs.total_count > runs.workflow_runs.length) throw new Error('Too many CI runs; inspect Actions manually.')
        return runs.workflow_runs
          .filter((run) => run.head_sha === id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)[0]
      }),
    )
    const runs = latest.filter((run): run is Run => !!run)
    return {
      passed: runs.length > 0 && runs.every((run) => run.status === 'completed' && run.conclusion === 'success'),
      runs: runs.map(runInfo),
    }
  }
  private async reviews(number: number) {
    const reviews = await this.api.get<Review[]>(`/pulls/${prNumber(number)}/reviews?per_page=100`)
    if (reviews.length >= 100) throw new Error('Too many PR reviews; inspect manually.')
    const latest = new Map<string, string>()
    for (const review of [...reviews].sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))) {
      if (review.user && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state))
        latest.set(review.user.login, review.state)
    }
    return {
      approved: [...latest.values()].includes('APPROVED'),
      changesRequested: [...latest.values()].includes('CHANGES_REQUESTED'),
    }
  }

  /** Read remote develop, not the possibly stale local checkout. */
  async inspect(name: string) {
    const head = await this.developHead()
    const { manifest } = await this.manifest(name, head)
    const prefix = `${packageName(name)}@`
    const refs = await this.api.get<Ref[]>(`/git/matching-refs/tags/${encode(prefix)}`)
    return {
      package: manifest.name,
      developSha: head,
      version: manifest.version,
      tags: refs.map((ref) => ref.ref.slice('refs/tags/'.length)).filter((tag) => tag.startsWith(prefix)),
    }
  }

  /** Atomically create a branch pointing to a new immutable version bump commit. */
  async prepare(name: string, bump: Bump, expectedDevelopSha: string) {
    const head = await this.developHead()
    if (head !== sha(expectedDevelopSha)) throw new Error('develop moved; inspect and retry with its new SHA.')
    const current = await this.manifest(name, head)
    const v = bumpVersion(current.manifest.version, bump)
    const branch = releaseBranch(name, v)
    if (await this.tagTarget(releaseTag(name, v))) throw new Error('Release tag already exists.')
    const existing = await this.api.optional<Ref>(branchPath(branch))
    if (existing) {
      await this.checkBump(name, v, existing.object.sha)
      return { branch, version: v, commitSha: existing.object.sha, existing: true }
    }
    const tree = await this.api.post<{ sha: string }>('/git/trees', {
      base_tree: sha(current.commit.tree.sha),
      tree: [
        {
          path: manifestPath(name),
          mode: '100644',
          type: 'blob',
          content: `${JSON.stringify({ ...current.manifest, version: v }, null, 2)}\n`,
        },
      ],
    })
    const commit = await this.api.post<{ sha: string }>('/git/commits', {
      message: bumpMessage(name, v),
      tree: sha(tree.sha),
      parents: [head],
    })
    await this.api.post('/git/refs', { ref: `refs/heads/${branch}`, sha: sha(commit.sha) })
    return { branch, version: v, commitSha: commit.sha, existing: false }
  }

  async openPr(name: string, v: string) {
    const branch = releaseBranch(name, v)
    const ref = await this.api.get<Ref>(branchPath(branch))
    await this.checkBump(name, v, ref.object.sha)
    const existing = await this.api.get<Pull[]>(
      `/pulls?state=open&base=develop&head=${encode(`${repository.split('/')[0]}:${branch}`)}&per_page=100`,
    )
    if (existing.length > 1) throw new Error('Multiple matching PRs; inspect manually.')
    const pull =
      existing[0] ??
      (await this.api.post<Pull>('/pulls', {
        title: releaseTitle(name, v),
        head: branch,
        base: develop,
        body: `Release ${releaseTag(name, v)}. Merge with a merge commit after approval and CI.`,
        draft: false,
      }))
    if (
      pull.title !== releaseTitle(name, v) ||
      pull.head.ref !== branch ||
      pull.head.sha !== ref.object.sha ||
      pull.base.ref !== develop
    )
      throw new Error('Existing PR does not match the inspected release branch.')
    return { number: pull.number, title: pull.title, headSha: pull.head.sha, url: pull.html_url }
  }

  async prStatus(number: number) {
    const { pull, name, v } = await this.getPull(number)
    const [ci, reviews] = await Promise.all([this.ci(pull.head.sha), this.reviews(number)])
    return {
      number,
      package: name,
      version: v,
      headSha: pull.head.sha,
      state: pull.state,
      draft: pull.draft,
      merged: pull.merged,
      mergeCommitSha: pull.merge_commit_sha,
      ci,
      reviews,
      url: pull.html_url,
    }
  }

  async mergePr(number: number, expectedHeadSha: string) {
    const { pull, name, v } = await this.getPull(number)
    if (pull.state !== 'open' || pull.draft || pull.head.sha !== sha(expectedHeadSha))
      throw new Error('PR is not ready or its head changed. Inspect before retrying.')
    await this.checkBump(name, v, pull.head.sha)
    const [ci, reviews] = await Promise.all([this.ci(pull.head.sha), this.reviews(number)])
    if (!ci.passed || reviews.changesRequested)
      throw new Error('CI must pass and changes-requested reviews must be resolved before merging.')
    const result = await this.api.put<{ merged: boolean; sha: string }>(`/pulls/${prNumber(number)}/merge`, {
      sha: expectedHeadSha,
      merge_method: 'merge',
    })
    if (!result.merged) throw new Error('GitHub did not merge the release PR.')
    return { number, mergeCommitSha: sha(result.sha), package: name, version: v }
  }

  async tag(name: string, v: string, target: { initial: true; developSha: string } | { initial: false; pr: number }) {
    const tag = releaseTag(name, v)
    const existing = await this.tagTarget(tag)
    let commitSha: string
    if (target.initial) {
      commitSha = sha(target.developSha)
      if (existing !== commitSha && (await this.developHead()) !== commitSha)
        throw new Error('develop moved; inspect again.')
      const refs = await this.api.get<Ref[]>(`/git/matching-refs/tags/${encode(`${name}@`)}`)
      if (refs.some((ref) => ref.ref !== `refs/tags/${tag}`))
        throw new Error('Package already has release tags; use the merged release PR.')
    } else {
      const { pull, name: prName, v: prVersion } = await this.getPull(target.pr)
      if (!pull.merged || !pull.merge_commit_sha || name !== prName || v !== prVersion)
        throw new Error('PR is not the merged release PR for this package/version.')
      await this.checkBump(name, v, pull.head.sha)
      commitSha = sha(pull.merge_commit_sha)
      const merge = await this.commit(commitSha)
      if (merge.parents.length !== 2 || merge.parents[1]?.sha !== pull.head.sha)
        throw new Error('Release PR must have been merged with a merge commit.')
    }
    await this.ancestor(commitSha)
    await this.checkVersion(name, v, commitSha)
    if (existing) {
      if (existing !== commitSha) throw new Error('Existing tag points to another commit; refusing to overwrite it.')
      return { tag, commitSha, existing: true }
    }
    const object = await this.api.post<{ sha: string }>('/git/tags', {
      tag,
      message: tag,
      object: commitSha,
      type: 'commit',
    })
    await this.api.post('/git/refs', { ref: `refs/tags/${tag}`, sha: sha(object.sha) })
    return { tag, commitSha, existing: false }
  }

  async publish(name: string, v: string) {
    const tag = releaseTag(name, v)
    const id = await this.tagTarget(tag)
    if (!id) throw new Error('Create the annotated release tag first.')
    await this.ancestor(id)
    await this.checkVersion(name, v, id)
    const existing = await this.api.optional<Release>(`/releases/tags/${encode(tag)}`)
    if (existing?.draft || existing?.prerelease) throw new Error('Existing draft/prerelease requires manual review.')
    const release =
      existing ??
      (await this.api.post<Release>('/releases', {
        tag_name: tag,
        name: tag,
        generate_release_notes: true,
        draft: false,
        prerelease: false,
      }))
    return { tag, commitSha: id, url: release.html_url, existing: !!existing, npmApproval }
  }

  async status(name: string, v: string) {
    const tag = releaseTag(name, v)
    const id = await this.tagTarget(tag)
    const release = await this.api.optional<Release>(`/releases/tags/${encode(tag)}`)
    if (!id || !release || release.draft || release.prerelease)
      return { tag, commitSha: id, published: false, npmApproval }
    const runs = await this.api.get<Runs>(
      `/actions/workflows/publish.yml/runs?event=release&head_sha=${id}&per_page=100`,
    )
    if (runs.total_count > runs.workflow_runs.length)
      throw new Error('Too many release runs; inspect Actions manually.')
    const matching = runs.workflow_runs
      .filter(
        (run) =>
          run.head_sha === id &&
          run.head_branch === tag &&
          (!release.published_at || run.created_at >= release.published_at),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
    const latest = matching[0]
    return {
      tag,
      commitSha: id,
      published: true,
      releaseUrl: release.html_url,
      workflow: latest ? runInfo(latest) : null,
      ciPassed: latest?.status === 'completed' && latest.conclusion === 'success',
      npmApproval,
      note: 'Verify successful staging in Actions, then approve the staged package on npm with 2FA. No matching run means pending or manual verification; do not assume success.',
    }
  }
}
