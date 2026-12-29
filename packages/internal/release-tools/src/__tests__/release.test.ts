import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { GitHub } from '../github.ts'
import { bumpVersion, packageName, ReleaseTools, version } from '../release.ts'

const base = 'a'.repeat(40)
const head = 'b'.repeat(40)
const merge = 'c'.repeat(40)
const tree = 'd'.repeat(40)
const blob = 'e'.repeat(40)
const tagObject = 'f'.repeat(40)
const pkg = 'pi-lockdown'
const tag = `${pkg}@0.2.0`
const branch = `release/${pkg}/0.2.0`
const path = `packages/${pkg}/package.json`
const repo = { full_name: 'rizvanJacob/rjac-pi' }
const ref = (sha: string, type = 'commit') => ({ object: { sha, type } })

function mock() {
  let develop = base
  let releaseHead: string | null = null
  let tagTarget: string | null = null
  let published = false
  let merged = false
  let badManifest = false
  let extraFile = false
  let badCi = false
  let changesRequested = false
  let priorTags = false
  let wrongMerge = false
  let wrongRun = false
  let opened = false
  const calls: { method: string; path: string; body?: object }[] = []
  const pull = () => ({
    number: 7,
    title: `chore(release): ${tag}`,
    state: merged ? 'closed' : 'open',
    draft: false,
    merged,
    merge_commit_sha: merged ? merge : null,
    html_url: 'https://github.com/rizvanJacob/rjac-pi/pull/7',
    head: { sha: head, ref: branch, repo },
    base: { ref: 'develop', repo },
  })
  const run = () => ({
    id: 42,
    head_sha: head,
    head_branch: branch,
    status: 'completed',
    conclusion: badCi ? 'failure' : 'success',
    html_url: 'https://github.com/rizvanJacob/rjac-pi/actions/runs/42',
    created_at: '2026-12-29T12:00:00Z',
  })
  const release = () => ({
    tag_name: tag,
    draft: false,
    prerelease: false,
    html_url: 'https://github.com/rizvanJacob/rjac-pi/releases/tag/pi-lockdown@0.2.0',
    published_at: '2026-12-29T12:00:00Z',
  })
  function respond(method: string, requested: string, body?: object): unknown {
    calls.push({ method, path: requested, ...(body ? { body } : {}) })
    if (method === 'GET') {
      if (requested === '/git/ref/heads/develop') return ref(develop)
      if (requested === `/git/ref/heads/${branch}`) return releaseHead ? ref(releaseHead) : null
      if (requested === `/git/ref/tags/${encodeURIComponent(tag)}`) return tagTarget ? ref(tagObject, 'tag') : null
      if (requested === `/git/tags/${tagObject}`) return { tag, object: { type: 'commit', sha: tagTarget } }
      if (requested.startsWith('/git/matching-refs/tags/'))
        return priorTags ? [{ ref: 'refs/tags/pi-lockdown@0.1.0' }] : []
      if (requested.startsWith('/git/commits/')) {
        const id = requested.split('/').at(-1)
        return {
          sha: id,
          message: id === head ? `chore: bump ${pkg} to 0.2.0` : 'other commit',
          tree: { sha: id === base ? base : tree },
          parents:
            id === merge
              ? wrongMerge
                ? [{ sha: head }]
                : [{ sha: base }, { sha: head }]
              : id === head
                ? [{ sha: base }]
                : [],
        }
      }
      if (requested.startsWith('/git/trees/'))
        return {
          sha: tree,
          truncated: false,
          tree: [{ path, type: 'blob', mode: '100644', sha: requested.includes(base) ? base : blob }],
        }
      if (requested.startsWith('/git/blobs/'))
        return {
          encoding: 'base64',
          content: Buffer.from(
            JSON.stringify({
              name: '@rjac/pi-lockdown',
              version: requested.endsWith(base) ? '0.1.0' : '0.2.0',
              ...(badManifest && !requested.endsWith(base) ? { scripts: { prepublishOnly: 'unexpected' } } : {}),
            }),
          ).toString('base64'),
        }
      if (requested.startsWith('/compare/'))
        return {
          status: 'ahead',
          files: [
            { filename: path, status: 'modified' },
            ...(extraFile ? [{ filename: '.github/workflows/publish.yml', status: 'modified' }] : []),
          ],
        }
      if (requested.startsWith('/pulls?')) return opened ? [pull()] : []
      if (requested === '/pulls/7') return pull()
      if (requested.startsWith('/pulls/7/reviews'))
        return changesRequested
          ? [{ user: { login: 'reviewer' }, state: 'CHANGES_REQUESTED', submitted_at: '2026-12-29T12:00:00Z' }]
          : []
      if (requested.startsWith('/actions/workflows/ci.yml/')) return { total_count: 1, workflow_runs: [run()] }
      if (requested.startsWith('/actions/workflows/publish.yml/'))
        return {
          total_count: 1,
          workflow_runs: [{ ...run(), head_sha: merge, head_branch: wrongRun ? 'pi-other@0.2.0' : tag }],
        }
      if (requested.startsWith('/releases/tags/')) return published ? release() : null
    }
    if (method === 'POST') {
      if (requested === '/git/trees') return { sha: tree }
      if (requested === '/git/commits') return { sha: head }
      if (requested === '/git/refs') {
        if ((body as { ref: string }).ref.startsWith('refs/heads/')) releaseHead = head
        else tagTarget = merge
        return {}
      }
      if (requested === '/pulls') {
        opened = true
        return pull()
      }
      if (requested === '/git/tags') return { sha: tagObject }
      if (requested === '/releases') {
        published = true
        return release()
      }
    }
    if (method === 'PUT' && requested === '/pulls/7/merge') {
      merged = true
      develop = merge
      return { merged, sha: merge }
    }
    throw new Error(`Unexpected mocked request: ${method} ${requested}`)
  }
  const api: GitHub = {
    async get<T>(p: string) {
      return respond('GET', p) as T
    },
    async optional<T>(p: string) {
      return respond('GET', p) as T | null
    },
    async post<T>(p: string, b: object) {
      return respond('POST', p, b) as T
    },
    async put<T>(p: string, b: object) {
      return respond('PUT', p, b) as T
    },
  }
  return {
    tools: new ReleaseTools(api),
    calls,
    setDevelop: (id: string) => {
      develop = id
    },
    setReleaseHead: () => {
      releaseHead = head
    },
    setTag: (id: string) => {
      tagTarget = id
    },
    setBadManifest: () => {
      badManifest = true
    },
    setExtraFile: () => {
      extraFile = true
    },
    setBadCi: () => {
      badCi = true
    },
    setChangesRequested: () => {
      changesRequested = true
    },
    setPriorTags: () => {
      priorTags = true
    },
    setWrongMerge: () => {
      wrongMerge = true
    },
    setWrongRun: () => {
      wrongRun = true
    },
    setMerged: () => {
      merged = true
      develop = merge
    },
  }
}

void test('stable version validation and bounded package names', () => {
  assert.equal(bumpVersion('0.1.2', 'major'), '1.0.0')
  assert.equal(bumpVersion('0.1.2', 'minor'), '0.2.0')
  assert.equal(bumpVersion('0.1.2', 'patch'), '0.1.3')
  for (const input of ['../pi-lockdown', '@rjac/pi-lockdown', 'pi-test\n', 'pi-test?foo', '-pi-test'])
    assert.throws(() => packageName(input))
  for (const input of ['1.0.0-beta', '01.0.0', '1.0.0\n', '1.9007199254740992.0']) assert.throws(() => version(input))
})

void test('complete release uses exact branch, version-only commit, merge commit, tag and generated notes', async () => {
  const { tools, calls } = mock()
  assert.equal((await tools.inspect(pkg)).developSha, base)
  assert.equal((await tools.prepare(pkg, 'minor', base)).branch, branch)
  const treeRequest = calls.find((call) => call.method === 'POST' && call.path === '/git/trees')!
  assert.deepEqual(treeRequest.body, {
    base_tree: base,
    tree: [
      { path, mode: '100644', type: 'blob', content: '{\n  "name": "@rjac/pi-lockdown",\n  "version": "0.2.0"\n}\n' },
    ],
  })
  assert.equal((await tools.prepare(pkg, 'minor', base)).existing, true)
  assert.equal((await tools.openPr(pkg, '0.2.0')).number, 7)
  assert.equal((await tools.prStatus(7)).ci.passed, true)
  assert.equal((await tools.mergePr(7, head)).mergeCommitSha, merge)
  assert.deepEqual(calls.find((call) => call.method === 'PUT')?.body, { sha: head, merge_method: 'merge' })
  assert.equal((await tools.tag(pkg, '0.2.0', { initial: false, pr: 7 })).commitSha, merge)
  assert.deepEqual(calls.find((call) => call.path === '/git/tags')?.body, {
    tag,
    message: tag,
    object: merge,
    type: 'commit',
  })
  assert.equal((await tools.tag(pkg, '0.2.0', { initial: false, pr: 7 })).existing, true)
  await tools.publish(pkg, '0.2.0')
  assert.deepEqual(calls.find((call) => call.path === '/releases')?.body, {
    tag_name: tag,
    name: tag,
    generate_release_notes: true,
    draft: false,
    prerelease: false,
  })
  assert.equal((await tools.publish(pkg, '0.2.0')).existing, true)
  assert.equal((await tools.status(pkg, '0.2.0')).ciPassed, true)
})

void test('stale develop/head and unexpected release contents fail closed', async () => {
  const a = mock()
  await assert.rejects(a.tools.prepare(pkg, 'minor', head), /develop moved/)
  assert.equal(a.calls.filter((call) => call.method !== 'GET').length, 0)
  a.setReleaseHead()
  a.setBadManifest()
  await assert.rejects(a.tools.openPr(pkg, '0.2.0'), /change only/)
  const b = mock()
  b.setReleaseHead()
  b.setExtraFile()
  await assert.rejects(b.tools.openPr(pkg, '0.2.0'), /modify only/)
  await assert.rejects(b.tools.mergePr(7, base), /head changed/)
  assert.equal(b.calls.filter((call) => call.method !== 'GET').length, 0)
})

void test('failed CI and changes-requested reviews block merges', async () => {
  const a = mock()
  a.setBadCi()
  await assert.rejects(a.tools.mergePr(7, head), /CI must pass/)
  const b = mock()
  b.setChangesRequested()
  await assert.rejects(b.tools.mergePr(7, head), /changes-requested/)
  assert.equal(b.calls.filter((call) => call.method !== 'GET').length, 0)
})

void test('initial release only on develop without prior tags; noninitial requires actual merge commit', async () => {
  const a = mock()
  a.setDevelop(merge)
  assert.equal((await a.tools.tag(pkg, '0.2.0', { initial: true, developSha: merge })).commitSha, merge)
  const b = mock()
  b.setDevelop(merge)
  b.setPriorTags()
  await assert.rejects(b.tools.tag(pkg, '0.2.0', { initial: true, developSha: merge }), /already has release tags/)
  const c = mock()
  c.setMerged()
  c.setWrongMerge()
  await assert.rejects(c.tools.tag(pkg, '0.2.0', { initial: false, pr: 7 }), /merge commit/)
})

void test('cannot move existing tags, publish without tag, or accept another tag’s workflow', async () => {
  const a = mock()
  a.setMerged()
  a.setTag(head)
  await assert.rejects(a.tools.tag(pkg, '0.2.0', { initial: false, pr: 7 }), /another commit/)
  const b = mock()
  await assert.rejects(b.tools.publish(pkg, '0.2.0'), /tag first/)
  b.setMerged()
  b.setTag(merge)
  await b.tools.publish(pkg, '0.2.0')
  b.setWrongRun()
  assert.equal((await b.tools.status(pkg, '0.2.0')).ciPassed, false)
})
