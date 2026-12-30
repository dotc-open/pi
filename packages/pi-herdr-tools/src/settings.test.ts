import { describe, expect, it } from 'vitest'

import { DEFAULT_CHILD_ENV } from './constants'
import { readChildEnvSetting, readProgramsSetting } from './settings'

describe('readProgramsSetting', () => {
  it('starts nothing when the key is absent or the list is empty', () => {
    expect(readProgramsSetting({}).size).toBe(0)
    expect(readProgramsSetting({ herdrTools: {} }).size).toBe(0)
    expect(readProgramsSetting({ herdrTools: { programs: [] } }).size).toBe(0)
  })

  it('keeps each program as its own argv tokens', () => {
    expect([...readProgramsSetting({ herdrTools: { programs: ['pi --help', 'zsh'] } }).entries()]).toEqual([
      ['pi --help', ['pi', '--help']],
      ['zsh', ['zsh']],
    ])
  })

  it('rejects a non-object root, a non-array list and shell syntax', () => {
    expect(() => readProgramsSetting({ herdrTools: [] })).toThrow('herdrTools must be an object')
    expect(() => readProgramsSetting({ herdrTools: { programs: 'ls' } })).toThrow(
      'herdrTools.programs must be an array of non-empty strings',
    )
    expect(() => readProgramsSetting({ herdrTools: { programs: [''] } })).toThrow(
      'herdrTools.programs must be an array of non-empty strings',
    )
    expect(() => readProgramsSetting({ herdrTools: { programs: ['rm -rf /; echo hi'] } })).toThrow(
      'Unsupported herdrTools.programs entry',
    )
  })
})

describe('readChildEnvSetting', () => {
  it('defaults to the TLS and proxy names when the key is absent', () => {
    expect(readChildEnvSetting({})).toEqual(DEFAULT_CHILD_ENV)
    expect(readChildEnvSetting({ herdrTools: { programs: [] } })).toEqual(DEFAULT_CHILD_ENV)
  })

  it('takes an explicit list, including a trailing * prefix match', () => {
    expect(readChildEnvSetting({ herdrTools: { childEnv: ['NODE_OPTIONS', 'PLATFORM_AI_API_KEY*'] } })).toEqual([
      'NODE_OPTIONS',
      'PLATFORM_AI_API_KEY*',
    ])
  })

  it('forwards nothing for an explicit empty list', () => {
    expect(readChildEnvSetting({ herdrTools: { childEnv: [] } })).toEqual([])
  })

  it('rejects a non-array list and names that are not env names', () => {
    expect(() => readChildEnvSetting({ herdrTools: { childEnv: 'NODE_OPTIONS' } })).toThrow(
      'herdrTools.childEnv must be an array of env names',
    )
    expect(() => readChildEnvSetting({ herdrTools: { childEnv: ['1BAD'] } })).toThrow('must be an array of env names')
    expect(() => readChildEnvSetting({ herdrTools: { childEnv: ['A B'] } })).toThrow('must be an array of env names')
    expect(() => readChildEnvSetting({ herdrTools: [] })).toThrow('herdrTools must be an object')
  })
})
