import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createConnectionContext,
  createNiceConnection,
  getToken,
  type Result,
} from '../src/index.js'
import {
  BASE_URL,
  connectionOptions,
  json,
  networkError,
  stubFetch,
  tokenBody,
} from './test-utils.js'

const PREFIX = 'Error in getToken: '

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

/** A token route that answers `tokenBody(token-<n>, expiresIn)` for the n-th request. */
function countingToken(...rest: [expiresIn?: number | undefined]) {
  let n = 0
  return () => {
    n += 1
    return json(tokenBody(`token-${n}`, ...rest))
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('getToken request', () => {
  it('sends one form-encoded password grant to the configured host', async () => {
    const { calls } = stubFetch({
      'POST /auth/token': () => json(tokenBody('token-1')),
    })

    const res = await createNiceConnection(connectionOptions()).getToken()

    expect(res).toStrictEqual({ success: true, data: 'token-1' })
    expect(calls).toHaveLength(1)
    const [call] = calls
    expect(call.method).toBe('POST')
    expect(call.url).toBe(`${BASE_URL}/auth/token`)
    expect(new URL(call.url).origin).toBe(new URL(BASE_URL).origin)
    expect(call.headers.get('content-type')).toBe(
      'application/x-www-form-urlencoded'
    )
    expect(call.headers.get('authorization')).toBeNull()
    expect(Object.fromEntries(new URLSearchParams(call.body))).toStrictEqual({
      grant_type: 'password',
      client_id: 'test-client-id',
      client_secret: 'test-client-secret',
      username: 'test-user',
      password: 'test-password',
    })
  })
})

describe('getToken sharing and cache', () => {
  it('shares one in-flight request between concurrent callers', async () => {
    const { calls } = stubFetch({ 'POST /auth/token': countingToken() })
    const nice = createNiceConnection(connectionOptions())

    const [a, b] = await Promise.all([nice.getToken(), nice.getToken()])

    expect(a).toStrictEqual({ success: true, data: 'token-1' })
    expect(b).toStrictEqual({ success: true, data: 'token-1' })
    expect(calls).toHaveLength(1)
  })

  it('serves a second call from the cache within the lifetime', async () => {
    const { calls } = stubFetch({ 'POST /auth/token': countingToken() })
    const nice = createNiceConnection(connectionOptions())

    const first = await nice.getToken()
    const second = await nice.getToken()

    expect(first).toStrictEqual({ success: true, data: 'token-1' })
    expect(second).toStrictEqual({ success: true, data: 'token-1' })
    expect(calls).toHaveLength(1)
  })

  it('refreshes 60 s before a 3600 s token expires', async () => {
    vi.useFakeTimers()
    const { calls } = stubFetch({ 'POST /auth/token': countingToken(3600) })
    const nice = createNiceConnection(connectionOptions())

    expect(await nice.getToken()).toStrictEqual({
      success: true,
      data: 'token-1',
    })

    vi.advanceTimersByTime(3_600_000 - 60_000 - 1)
    expect(await nice.getToken()).toStrictEqual({
      success: true,
      data: 'token-1',
    })
    expect(calls).toHaveLength(1)

    vi.advanceTimersByTime(2)
    expect(await nice.getToken()).toStrictEqual({
      success: true,
      data: 'token-2',
    })
    expect(calls).toHaveLength(2)
  })

  it('keeps half the lifetime of a short-lived token (60 s refreshes after 30 s)', async () => {
    vi.useFakeTimers()
    const { calls } = stubFetch({ 'POST /auth/token': countingToken(60) })
    const nice = createNiceConnection(connectionOptions())

    expect(await nice.getToken()).toStrictEqual({
      success: true,
      data: 'token-1',
    })

    vi.advanceTimersByTime(30_000 - 1)
    expect(await nice.getToken()).toStrictEqual({
      success: true,
      data: 'token-1',
    })
    expect(calls).toHaveLength(1)

    vi.advanceTimersByTime(2)
    expect(await nice.getToken()).toStrictEqual({
      success: true,
      data: 'token-2',
    })
    expect(calls).toHaveLength(2)
  })

  it('keeps a token without expires_in until the cache is invalidated', async () => {
    vi.useFakeTimers()
    const { calls } = stubFetch({
      'POST /auth/token': countingToken(undefined),
    })
    const options = connectionOptions()
    const context = createConnectionContext(options)
    const action = getToken(options, context)

    expect(await action()).toStrictEqual({ success: true, data: 'token-1' })

    vi.advanceTimersByTime(365 * 24 * 60 * 60 * 1000)
    expect(await action()).toStrictEqual({ success: true, data: 'token-1' })
    expect(calls).toHaveLength(1)

    context.tokens.invalidate()
    expect(await action()).toStrictEqual({ success: true, data: 'token-2' })
    expect(calls).toHaveLength(2)
  })
})

describe('getToken refusals', () => {
  it('maps a 401 from the token endpoint to AUTH with one prefix', async () => {
    const { calls } = stubFetch({
      'POST /auth/token': () =>
        json({ error: 'invalid_grant' }, { status: 401 }),
    })

    const res = await createNiceConnection(connectionOptions()).getToken()

    expect(res).toMatchObject({ success: false, code: 'AUTH', status: 401 })
    if (res.success) throw new Error('expected a failure')
    expect(res.error.startsWith(PREFIX)).toBe(true)
    expect(occurrences(res.error, 'Error in getToken:')).toBe(1)
    expect(calls).toHaveLength(1)
  })

  it('maps a 2xx without access_token to PARSE', async () => {
    const { calls } = stubFetch({
      'POST /auth/token': () =>
        json({ token_type: 'Bearer', expires_in: 3600 }),
    })

    const res = await createNiceConnection(connectionOptions()).getToken()

    expect(res).toMatchObject({ success: false, code: 'PARSE' })
    if (res.success) throw new Error('expected a failure')
    expect(res.error.startsWith(PREFIX)).toBe(true)
    expect(occurrences(res.error, 'Error in getToken:')).toBe(1)
    expect(calls).toHaveLength(1)
  })
})

describe('getToken abort', () => {
  it("resolves an aborted caller with ABORTED without cancelling the other caller's shared request", async () => {
    let release: (response: Response) => void = () => {}
    const { calls } = stubFetch({
      'POST /auth/token': () =>
        new Promise<Response>((resolve) => {
          release = resolve
        }),
    })
    const nice = createNiceConnection(connectionOptions())
    const controller = new AbortController()

    const a = nice.getToken({ signal: controller.signal })
    const b = nice.getToken()
    // Let the shared request reach fetch before aborting A.
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1)
    })
    controller.abort()

    const resA = await a
    expect(resA).toMatchObject({ success: false, code: 'ABORTED' })
    if (resA.success) throw new Error('expected a failure')
    expect(resA.error.startsWith(PREFIX)).toBe(true)
    expect(occurrences(resA.error, 'Error in getToken:')).toBe(1)

    release(json(tokenBody('token-1')))
    expect(await b).toStrictEqual({ success: true, data: 'token-1' })
    expect(calls).toHaveLength(1)
  })
})

describe('getToken call options', () => {
  it('treats null options as no options', async () => {
    const { calls } = stubFetch({
      'POST /auth/token': () => json(tokenBody('token-1')),
    })

    const res = await createNiceConnection(connectionOptions()).getToken(null)

    expect(res).toStrictEqual({ success: true, data: 'token-1' })
    expect(calls).toHaveLength(1)
  })

  it('refuses a zero timeout with INVALID_REQUEST and sends nothing', async () => {
    const { calls } = stubFetch({
      'POST /auth/token': () => json(tokenBody('token-1')),
    })

    const res = await createNiceConnection(connectionOptions()).getToken({
      timeout: 0,
    })

    expect(res).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    if (res.success) throw new Error('expected a failure')
    expect(res.error.startsWith(PREFIX)).toBe(true)
    expect(calls).toHaveLength(0)
  })

  it('refuses a signal that is not an AbortSignal with INVALID_REQUEST and sends nothing', async () => {
    const { calls } = stubFetch({
      'POST /auth/token': () => json(tokenBody('token-1')),
    })

    const res = await createNiceConnection(connectionOptions()).getToken({
      signal: 'x' as unknown as AbortSignal,
    })

    expect(res).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    if (res.success) throw new Error('expected a failure')
    expect(res.error.startsWith(PREFIX)).toBe(true)
    expect(calls).toHaveLength(0)
  })
})

describe('getToken failures carry no secrets', () => {
  const { clientSecret, password } = connectionOptions()

  function expectNoSecrets(res: Result<string>): void {
    expect(res.success).toBe(false)
    if (res.success) return
    expect(res.error).not.toContain(clientSecret)
    expect(res.error).not.toContain(password)
  }

  it('leaves the client secret and password out of every failure', async () => {
    const results: Result<string>[] = []

    let route: () => Response | Promise<Response> = () =>
      json({ error: 'invalid_grant' }, { status: 401 })
    const { calls } = stubFetch({ 'POST /auth/token': () => route() })
    const nice = createNiceConnection(connectionOptions())

    results.push(await nice.getToken())

    route = () => json({ token_type: 'Bearer' })
    results.push(await nice.getToken())

    route = () => {
      throw networkError()
    }
    results.push(await nice.getToken())

    route = () => new Promise<Response>(() => {})
    const controller = new AbortController()
    // The short timeout lets the stalled shared request settle after the test.
    const pending = nice.getToken({ signal: controller.signal, timeout: 1000 })
    await vi.waitFor(() => {
      expect(calls).toHaveLength(4)
    })
    controller.abort()
    results.push(await pending)

    results.push(await nice.getToken({ timeout: 0 }))

    expect(results.map((res) => !res.success && res.code)).toStrictEqual([
      'AUTH',
      'PARSE',
      'NETWORK',
      'ABORTED',
      'INVALID_REQUEST',
    ])
    expect(calls).toHaveLength(4)
    for (const res of results) expectNoSecrets(res)
  })
})
