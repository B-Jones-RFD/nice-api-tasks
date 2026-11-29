import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createConnectionContext,
  createNiceConnection,
  getExtractData,
  getExtractStatus,
  getToken,
  runExtract,
  startExtract,
  validateNiceOptions,
  type NiceConnectionOptions,
} from '../src/index.js'
import { connectionOptions, stubFetch } from './test-utils.js'

/** Valid options with `overrides` applied, typed loosely so a test can pass a bad value. */
function withOptions(
  overrides: Record<string, unknown>
): NiceConnectionOptions {
  return { ...connectionOptions(), ...overrides } as NiceConnectionOptions
}

/** Valid options with `key` removed. */
function without(key: keyof NiceConnectionOptions): NiceConnectionOptions {
  const options: Record<string, unknown> = { ...connectionOptions() }
  delete options[key]
  return options as NiceConnectionOptions
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createNiceConnection', () => {
  it('performs no network I/O when the connection is created', () => {
    const { calls } = stubFetch({})

    const connection = createNiceConnection(connectionOptions())

    expect(calls).toHaveLength(0)
    expect(typeof connection.getToken).toBe('function')
    expect(typeof connection.startExtract).toBe('function')
    expect(typeof connection.getExtractStatus).toBe('function')
    expect(typeof connection.runExtract).toBe('function')
    expect(typeof connection.getExtractData).toBe('function')
  })

  it('throws a TypeError for malformed options', () => {
    expect(() => createNiceConnection(withOptions({ timeout: 0 }))).toThrow(
      TypeError
    )
  })
})

describe('validateNiceOptions', () => {
  it.each<[string, NiceConnectionOptions]>([
    ['the test options', connectionOptions()],
    [
      'a base URL with a trailing slash',
      withOptions({ baseUrl: 'https://h.example/' }),
    ],
    ['a positive integer timeout', withOptions({ timeout: 1000 })],
    ['an empty retry object', withOptions({ retry: {} })],
    [
      'a full retry object',
      withOptions({
        retry: {
          retries: 0,
          baseDelayMs: 0,
          maxDelayMs: 0,
          retryOn: () => false,
        },
      }),
    ],
  ])('accepts %s', (_name, options) => {
    expect(() => validateNiceOptions(options)).not.toThrow()
  })

  it.each<[string, unknown, string]>([
    // Options that are not an object.
    [
      'undefined options',
      undefined,
      'NiceConnectionOptions must be an object (got undefined)',
    ],
    [
      'null options',
      null,
      'NiceConnectionOptions must be an object (got null)',
    ],
    [
      'string options',
      'https://h.example',
      "NiceConnectionOptions must be an object (got 'https://h.example')",
    ],
    [
      'array options',
      [],
      'NiceConnectionOptions must be an object (got array)',
    ],

    // baseUrl.
    [
      'a missing baseUrl',
      without('baseUrl'),
      'NiceConnectionOptions.baseUrl must be a string (got undefined)',
    ],
    [
      'a numeric baseUrl',
      withOptions({ baseUrl: 42 }),
      'NiceConnectionOptions.baseUrl must be a string (got 42)',
    ],
    [
      'a baseUrl that is not a URL',
      withOptions({ baseUrl: 'not a url' }),
      "NiceConnectionOptions.baseUrl must be an absolute URL (got 'not a url')",
    ],
    [
      'an http: baseUrl',
      withOptions({ baseUrl: 'http://h.example' }),
      "NiceConnectionOptions.baseUrl must use https: (got 'http:')",
    ],
    [
      'a baseUrl with user info',
      withOptions({ baseUrl: 'https://user:pass@h.example' }),
      'NiceConnectionOptions.baseUrl must not contain user info',
    ],
    [
      'a baseUrl with a user name only',
      withOptions({ baseUrl: 'https://user@h.example' }),
      'NiceConnectionOptions.baseUrl must not contain user info',
    ],
    [
      'a baseUrl with a path',
      withOptions({ baseUrl: 'https://h.example/api' }),
      "NiceConnectionOptions.baseUrl must be an origin with no path (got path '/api')",
    ],

    // Credentials.
    [
      'an empty clientId',
      withOptions({ clientId: '' }),
      "NiceConnectionOptions.clientId must be a non-empty string (got '')",
    ],
    [
      'an empty clientSecret',
      withOptions({ clientSecret: '' }),
      'NiceConnectionOptions.clientSecret must be a non-empty string (got string)',
    ],
    [
      'an empty username',
      withOptions({ username: '' }),
      "NiceConnectionOptions.username must be a non-empty string (got '')",
    ],
    [
      'an empty password',
      withOptions({ password: '' }),
      'NiceConnectionOptions.password must be a non-empty string (got string)',
    ],
    [
      'a missing clientId',
      without('clientId'),
      'NiceConnectionOptions.clientId must be a non-empty string (got undefined)',
    ],
    [
      'a numeric username',
      withOptions({ username: 7 }),
      'NiceConnectionOptions.username must be a non-empty string (got 7)',
    ],

    // timeout.
    [
      'a timeout of 0',
      withOptions({ timeout: 0 }),
      'NiceConnectionOptions.timeout must be a positive integer of milliseconds (got 0)',
    ],
    [
      'a timeout of -1',
      withOptions({ timeout: -1 }),
      'NiceConnectionOptions.timeout must be a positive integer of milliseconds (got -1)',
    ],
    [
      'a timeout of 1.5',
      withOptions({ timeout: 1.5 }),
      'NiceConnectionOptions.timeout must be a positive integer of milliseconds (got 1.5)',
    ],
    [
      "a timeout of '1000'",
      withOptions({ timeout: '1000' }),
      "NiceConnectionOptions.timeout must be a positive integer of milliseconds (got '1000')",
    ],

    // retry.
    [
      'a retry that is not an object',
      withOptions({ retry: 3 }),
      'NiceConnectionOptions.retry must be an object (got 3)',
    ],
    [
      'a null retry',
      withOptions({ retry: null }),
      'NiceConnectionOptions.retry must be an object (got null)',
    ],
    [
      'an array retry',
      withOptions({ retry: [] }),
      'NiceConnectionOptions.retry must be an object (got array)',
    ],
    [
      'a negative retries',
      withOptions({ retry: { retries: -1 } }),
      'NiceConnectionOptions.retry.retries must be a finite non-negative number (got -1)',
    ],
    [
      'an infinite retries',
      withOptions({ retry: { retries: Infinity } }),
      'NiceConnectionOptions.retry.retries must be a finite non-negative number (got Infinity)',
    ],
    [
      'a string retries',
      withOptions({ retry: { retries: '2' } }),
      "NiceConnectionOptions.retry.retries must be a finite non-negative number (got '2')",
    ],
    [
      'a negative baseDelayMs',
      withOptions({ retry: { baseDelayMs: -1 } }),
      'NiceConnectionOptions.retry.baseDelayMs must be a finite non-negative number (got -1)',
    ],
    [
      'a NaN maxDelayMs',
      withOptions({ retry: { maxDelayMs: NaN } }),
      'NiceConnectionOptions.retry.maxDelayMs must be a finite non-negative number (got NaN)',
    ],
    [
      'a retryOn that is not a function',
      withOptions({ retry: { retryOn: true } }),
      'NiceConnectionOptions.retry.retryOn must be a function (got boolean)',
    ],
  ])(
    'rejects %s with a TypeError naming the option',
    (_name, options, message) => {
      const validate = () =>
        validateNiceOptions(options as NiceConnectionOptions)
      expect(validate).toThrow(TypeError)
      expect(validate).toThrow(message)
    }
  )

  it.each<[string, 'clientSecret' | 'password', unknown, string]>([
    ['a numeric clientSecret', 'clientSecret', 12345, '12345'],
    ['a numeric password', 'password', 12345, '12345'],
    [
      'a clientSecret wrapped in an array',
      'clientSecret',
      ['s3cr3t-client-value'],
      's3cr3t',
    ],
    [
      'a password wrapped in an object',
      'password',
      { value: 'hunter2-s3cr3t' },
      'hunter2',
    ],
  ])('reports %s by type only, never by value', (_name, key, value, leak) => {
    let error: unknown
    try {
      validateNiceOptions(withOptions({ [key]: value }))
    } catch (caught) {
      error = caught
    }

    expect(error).toBeInstanceOf(TypeError)
    const { message } = error as TypeError
    expect(message).toContain(`NiceConnectionOptions.${key}`)
    expect(message).toContain(`(got ${typeof value})`)
    expect(message).not.toContain(leak)
  })
})

describe('standalone factories', () => {
  const bad = withOptions({ baseUrl: 'http://h.example' })

  it('createConnectionContext throws a TypeError for malformed options', () => {
    expect(() => createConnectionContext(bad)).toThrow(TypeError)
    expect(() => createConnectionContext(bad)).toThrow(
      'NiceConnectionOptions.baseUrl'
    )
  })

  it.each([
    ['getToken', getToken],
    ['startExtract', startExtract],
    ['getExtractStatus', getExtractStatus],
    ['runExtract', runExtract],
    ['getExtractData', getExtractData],
  ] as const)(
    '%s throws a TypeError for malformed options without a context',
    (_name, factory) => {
      expect(() => factory(bad)).toThrow(TypeError)
      expect(() => factory(bad)).toThrow('NiceConnectionOptions.baseUrl')
    }
  )

  it('getToken throws a TypeError for malformed options with a context', () => {
    const context = createConnectionContext(connectionOptions())

    expect(() => getToken(bad, context)).toThrow(TypeError)
    expect(() => getToken(bad, context)).toThrow(
      'NiceConnectionOptions.baseUrl'
    )
  })

  it('creating a standalone action performs no network I/O', () => {
    const { calls } = stubFetch({})

    const action = getToken(connectionOptions())

    expect(calls).toHaveLength(0)
    expect(typeof action).toBe('function')
  })
})
