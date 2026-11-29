import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createNiceConnection,
  type GetExtractStatusOptions,
  type RetryOptions,
} from '../src/index.js'
import {
  BASE_URL,
  JOB_ID,
  connectionOptions,
  json,
  statusBody,
  stubFetch,
  text,
  tokenBody,
  type Call,
  type RouteHandler,
} from './test-utils.js'

const STATUS_ROUTE = `GET /data-extraction/v1/jobs/${JOB_ID}`

/** The status requests among `calls`, leaving out the token request. */
function statusCalls(calls: Call[]): Call[] {
  return calls.filter((call) =>
    new URL(call.url).pathname.startsWith('/data-extraction/v1/jobs/')
  )
}

/** Answers each request with the next response, repeating the last one. */
function sequence(...responses: (() => Response)[]): RouteHandler {
  let n = 0
  return () => responses[Math.min(n++, responses.length - 1)]()
}

const unavailable = (headers?: Record<string, string>) => () =>
  text('Service Unavailable', { status: 503, headers })
const succeeded = () => () => json(statusBody('SUCCEEDED'))

function connect(retry?: RetryOptions) {
  return createNiceConnection(
    connectionOptions(retry === undefined ? {} : { retry })
  )
}

/**
 * Lets pending I/O and promise callbacks run, one real event-loop turn at a
 * time, until `check` passes. Only `setTimeout` is faked in these tests, so
 * `setImmediate` still turns the real loop.
 */
async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !check(); i++)
    await new Promise<void>((resolve) => setImmediate(resolve))
  expect(check()).toBe(true)
}

afterEach(() => {
  // Restore spies first: one may wrap the fake setTimeout.
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('getExtractStatus', () => {
  it('returns the parsed status of the job', async () => {
    const { calls } = stubFetch({
      'POST /auth/token': () => json(tokenBody('token-1')),
      [STATUS_ROUTE]: succeeded(),
    })

    const res = await connect().getExtractStatus({ jobId: JOB_ID })

    expect(res).toStrictEqual({ success: true, data: statusBody('SUCCEEDED') })
    const [status] = statusCalls(calls)
    expect(status.method).toBe('GET')
    expect(status.headers.get('authorization')).toBe('Bearer token-1')
  })

  it('encodes the jobId so it stays one path segment', async () => {
    const path = '/data-extraction/v1/jobs/a%2Fb%3Fc%23d'
    const { calls } = stubFetch({
      'POST /auth/token': () => json(tokenBody()),
      [`GET ${path}`]: succeeded(),
    })

    const res = await connect().getExtractStatus({ jobId: 'a/b?c#d' })

    expect(res.success).toBe(true)
    expect(statusCalls(calls).map((call) => call.url)).toStrictEqual([
      `${BASE_URL}${path}`,
    ])
  })

  describe('refuses bad options before sending anything', () => {
    it.each([
      ['a missing jobId', {}],
      ['an empty jobId', { jobId: '' }],
      ['a non-string jobId', { jobId: 42 }],
      ['null options', null],
    ])('%s', async (_name, options) => {
      const { calls } = stubFetch({})

      const res = await connect().getExtractStatus(
        options as unknown as GetExtractStatusOptions
      )

      expect(res).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
      expect(calls).toHaveLength(0)
    })
  })

  it('prefixes failure messages with the action name', async () => {
    stubFetch({
      'POST /auth/token': () => json(tokenBody()),
      [STATUS_ROUTE]: unavailable(),
    })

    const res = await connect().getExtractStatus({ jobId: JOB_ID })

    expect(res).toStrictEqual({
      success: false,
      code: 'HTTP',
      status: 503,
      error: 'Error in getExtractStatus: HTTP 503: Service Unavailable',
      details: 'Service Unavailable',
    })
  })

  describe('retry', () => {
    it('sends one request when retry is not set', async () => {
      const { calls } = stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: sequence(unavailable(), succeeded()),
      })

      const res = await connect().getExtractStatus({ jobId: JOB_ID })

      expect(res).toMatchObject({ success: false, code: 'HTTP', status: 503 })
      expect(statusCalls(calls)).toHaveLength(1)
    })

    it('retries a transient failure and returns the success', async () => {
      // Full jitter picks a wait in [0, cap); zero keeps the test from waiting.
      vi.spyOn(Math, 'random').mockReturnValue(0)
      const { calls } = stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: sequence(unavailable(), succeeded()),
      })

      const res = await connect({}).getExtractStatus({ jobId: JOB_ID })

      expect(res).toStrictEqual({
        success: true,
        data: statusBody('SUCCEEDED'),
      })
      expect(statusCalls(calls)).toHaveLength(2)
    })

    it('stops after `retries` further attempts', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0)
      const { calls } = stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: unavailable(),
      })

      const res = await connect({ retries: 3 }).getExtractStatus({
        jobId: JOB_ID,
      })

      expect(res).toMatchObject({ success: false, code: 'HTTP', status: 503 })
      expect(statusCalls(calls)).toHaveLength(4)
    })

    it('backs off exponentially with full jitter, capped at maxDelayMs', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      vi.spyOn(Math, 'random').mockReturnValue(0.5)
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
      const backoffWaits = () =>
        setTimeoutSpy.mock.calls
          .map(([, ms]) => ms)
          // Leave out each request's own 30 s timeout timer.
          .filter((ms) => ms !== 30_000)
      stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: unavailable(),
      })

      const pending = connect({
        retries: 3,
        baseDelayMs: 1000,
        maxDelayMs: 3000,
      }).getExtractStatus({ jobId: JOB_ID })
      for (let n = 1; n <= 3; n++) {
        await until(() => backoffWaits().length === n)
        await vi.advanceTimersByTimeAsync(backoffWaits()[n - 1] ?? 0)
      }
      const res = await pending

      expect(res.success).toBe(false)
      // Half of each cap: 1000, 2000, then 4000 capped at 3000.
      expect(backoffWaits()).toStrictEqual([500, 1000, 1500])
    })

    it('waits for the Retry-After the server sends, then retries', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
      const { calls } = stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: sequence(
          unavailable({ 'Retry-After': '1' }),
          succeeded()
        ),
      })

      const pending = connect({ maxDelayMs: 5000 }).getExtractStatus({
        jobId: JOB_ID,
      })
      await until(() => setTimeoutSpy.mock.calls.some(([, ms]) => ms === 1000))

      await vi.advanceTimersByTimeAsync(999)
      expect(statusCalls(calls)).toHaveLength(1)

      await vi.advanceTimersByTimeAsync(1)
      const res = await pending

      expect(res).toStrictEqual({
        success: true,
        data: statusBody('SUCCEEDED'),
      })
      expect(statusCalls(calls)).toHaveLength(2)
    })

    it('stops at once when Retry-After exceeds maxDelayMs', async () => {
      const { calls } = stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: sequence(
          unavailable({ 'Retry-After': '10' }),
          succeeded()
        ),
      })

      const res = await connect({ maxDelayMs: 5000 }).getExtractStatus({
        jobId: JOB_ID,
      })

      expect(res).toMatchObject({
        success: false,
        code: 'HTTP',
        status: 503,
        retryAfterMs: 10_000,
      })
      expect(statusCalls(calls)).toHaveLength(1)
    })

    it('stops when the signal aborts during the backoff wait', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
      const { calls } = stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: sequence(
          unavailable({ 'Retry-After': '1' }),
          succeeded()
        ),
      })
      const controller = new AbortController()

      const pending = connect({}).getExtractStatus({
        jobId: JOB_ID,
        signal: controller.signal,
      })
      await until(() => setTimeoutSpy.mock.calls.some(([, ms]) => ms === 1000))
      controller.abort()
      const res = await pending

      expect(res).toMatchObject({ success: false, code: 'HTTP', status: 503 })
      // Nothing more is sent, even once the wait would have ended.
      await vi.advanceTimersByTimeAsync(5000)
      expect(statusCalls(calls)).toHaveLength(1)
    })

    it('does not retry when the signal is already aborted', async () => {
      const { calls } = stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: succeeded(),
      })

      const res = await connect({}).getExtractStatus({
        jobId: JOB_ID,
        signal: AbortSignal.abort(),
      })

      expect(res).toMatchObject({ success: false, code: 'ABORTED' })
      expect(statusCalls(calls)).toHaveLength(0)
    })

    it('stops after one request when retryOn returns false', async () => {
      const retryOn = vi.fn(() => false)
      const { calls } = stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: sequence(unavailable(), succeeded()),
      })

      const res = await connect({ retryOn }).getExtractStatus({ jobId: JOB_ID })

      expect(res).toMatchObject({ success: false, code: 'HTTP', status: 503 })
      expect(statusCalls(calls)).toHaveLength(1)
      expect(retryOn).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: 'HTTP', status: 503 }),
        1
      )
    })

    it('stops after one request, and still resolves, when retryOn throws', async () => {
      const retryOn = vi.fn((): boolean => {
        throw new Error('retryOn bug')
      })
      const { calls } = stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: sequence(unavailable(), succeeded()),
      })

      const res = await connect({ retryOn }).getExtractStatus({ jobId: JOB_ID })

      expect(res).toMatchObject({
        success: false,
        code: 'HTTP',
        status: 503,
        error: 'Error in getExtractStatus: HTTP 503: Service Unavailable',
      })
      expect(statusCalls(calls)).toHaveLength(1)
      expect(retryOn).toHaveBeenCalledOnce()
    })

    it('never retries a 404 with the default predicate', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0)
      const { calls } = stubFetch({
        'POST /auth/token': () => json(tokenBody()),
        [STATUS_ROUTE]: sequence(
          () => json({ error: 'not found' }, { status: 404 }),
          succeeded()
        ),
      })

      const res = await connect({}).getExtractStatus({ jobId: JOB_ID })

      expect(res).toMatchObject({
        success: false,
        code: 'HTTP',
        status: 404,
        details: { error: 'not found' },
      })
      expect(statusCalls(calls)).toHaveLength(1)
    })
  })
})
