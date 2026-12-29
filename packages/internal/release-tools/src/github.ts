import { spawn } from 'node:child_process'

export const repository = 'rizvanJacob/rjac-pi'
const baseUrl = `https://api.github.com/repos/${repository}`
const maxBytes = 8 * 1024 * 1024

export class GitHubError extends Error {
  readonly status: number

  constructor(status: number) {
    super(`GitHub returned HTTP ${status}. Check repository permissions and current release state.`)
    this.status = status
  }
}

export interface GitHub {
  get<T>(path: string): Promise<T>
  post<T>(path: string, body: object): Promise<T>
  put<T>(path: string, body: object): Promise<T>
  optional<T>(path: string): Promise<T | null>
}

/** Curl config values are quoted, never interpreted as shell or curl options. */
export function quoteConfig(value: string): string {
  if ([...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
    throw new Error('Invalid curl config value.')
  }
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

export function createGitHub(signal?: AbortSignal): GitHub {
  const token = process.env.RJAC_RELEASE_GITHUB_TOKEN
  if (!token || !/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error('Set RJAC_RELEASE_GITHUB_TOKEN in the Pi process environment (see README).')
  }

  async function request<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: object): Promise<T> {
    // Only internal callers construct paths; no tool accepts a URL, method or body.
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || path.includes('#')) {
      throw new Error('Invalid internal GitHub API path.')
    }
    const config = [
      `header = ${quoteConfig(`Authorization: Bearer ${token}`)}`,
      'header = "Accept: application/vnd.github+json"',
      'header = "X-GitHub-Api-Version: 2022-11-28"',
      'header = "Content-Type: application/json"',
      ...(body ? [`data-binary = ${quoteConfig(JSON.stringify(body))}`] : []),
    ].join('\n')
    // Avoid shell, ~/.curlrc, redirects, retries, token-bearing argv, and raw API errors.
    const env = { ...process.env }
    delete env.RJAC_RELEASE_GITHUB_TOKEN
    const response = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        'curl',
        [
          '--disable',
          '--config',
          '-',
          '--silent',
          '--show-error',
          '--globoff',
          '--proto',
          '=https',
          '--connect-timeout',
          '10',
          '--max-time',
          '45',
          '--max-filesize',
          String(maxBytes),
          '--request',
          method,
          '--url',
          `${baseUrl}${path}`,
          '--write-out',
          '\n%{http_code}',
        ],
        { env, stdio: ['pipe', 'pipe', 'ignore'], ...(signal ? { signal } : {}) },
      )
      const chunks: Buffer[] = []
      let size = 0
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > maxBytes) {
          child.kill()
          reject(new Error('GitHub response exceeded the size limit.'))
        } else chunks.push(chunk)
      })
      child.on('error', () => reject(new Error('Could not run curl or request was cancelled.')))
      child.on('close', (code) => {
        if (code !== 0) reject(new Error('GitHub request failed or timed out. Inspect state before retrying.'))
        else resolve(Buffer.concat(chunks).toString('utf8'))
      })
      child.stdin.on('error', () => reject(new Error('Could not send request to curl.')))
      child.stdin.end(`${config}\n`)
    })
    const status = Number(response.slice(-3))
    if (status < 200 || status >= 300 || !Number.isInteger(status)) throw new GitHubError(status)
    try {
      return JSON.parse(response.slice(0, -4)) as T
    } catch {
      throw new Error('GitHub returned invalid JSON.')
    }
  }

  return {
    get: (path) => request('GET', path),
    post: (path, body) => request('POST', path, body),
    put: (path, body) => request('PUT', path, body),
    async optional<T>(path: string) {
      try {
        return await request<T>('GET', path)
      } catch (error) {
        if (error instanceof GitHubError && error.status === 404) return null
        throw error
      }
    },
  }
}
