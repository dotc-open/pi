import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { createGitHub, quoteConfig } from '../github.ts'

void test('quoteConfig rejects newlines and escapes quotes and backslashes', () => {
  assert.throws(() => quoteConfig('header\nurl = https://evil.example'))
  assert.equal(quoteConfig('a"\\b'), '"a\\"\\\\b"')
})

// Exercise the real curl subprocess boundary, without making a network request.
void test('curl receives credentials only over stdin and uses fixed safe arguments', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'release-curl-'))
  const oldPath = process.env.PATH
  const oldToken = process.env.RJAC_RELEASE_GITHUB_TOKEN
  try {
    const script = `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
const stdin = fs.readFileSync(0, 'utf8')
if (args[0] !== '--disable' || args.includes('--location') || args.join(' ').includes('test_secret') || process.env.RJAC_RELEASE_GITHUB_TOKEN || !stdin.includes('Authorization: Bearer test_secret') || !args.includes('https://api.github.com/repos/rizvanJacob/rjac-pi/git/refs')) process.exit(1)
process.stdout.write(JSON.stringify({ success: true }) + '\\n200')
`
    await writeFile(join(dir, 'curl'), script, { mode: 0o700 })
    process.env.PATH = dir
    process.env.RJAC_RELEASE_GITHUB_TOKEN = 'test_secret'
    assert.deepEqual(await createGitHub().post('/git/refs', { ref: 'refs/tags/pi-demo@1.0.0' }), { success: true })
    process.env.RJAC_RELEASE_GITHUB_TOKEN = 'bad\nheader'
    assert.throws(() => createGitHub(), /Set RJAC_RELEASE_GITHUB_TOKEN/)
  } finally {
    if (oldPath === undefined) delete process.env.PATH
    else process.env.PATH = oldPath
    if (oldToken === undefined) delete process.env.RJAC_RELEASE_GITHUB_TOKEN
    else process.env.RJAC_RELEASE_GITHUB_TOKEN = oldToken
    await rm(dir, { recursive: true, force: true })
  }
})
