import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNiceConnection } from '../src/index.js'
import type { RunExtractOptions } from '../src/index.js'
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

const START_ROUTE = 'POST /data-extraction/v1/jobs'
const STATUS_ROUTE = `GET /data-extraction/v1/jobs/${JOB_ID}`
const START_URL = `${BASE_URL}/data-extraction/v1/jobs`
const STATUS_URL = `${BASE_URL}/data-extraction/v1/jobs/${JOB_ID}`

const extract: RunExtractOptions = {
  entityName: 'contacts',
  version: '4',
  startDate: '2026-01-01',
  endDate: '2026-01-02',
}

/** Answers each status check with the next status, repeating the last one. */
function statusSequence(...statuses: string[]): RouteHandler {
  let n = 0
  return () => json(statusBody(statuses[Math.min(n++, statuses.length - 1)]))
}

/** Stubs the token, start and status routes; `status` answers the status checks. */
function stubExtract(
  status: RouteHandler,
  start: RouteHandler = () => json(JOB_ID)
): { calls: Call[]; statusCalls: () => Call[]; startCalls: () => Call[] } {
  const { calls } = stubFetch({
    'POST /auth/token': () => json(tokenBody()),
    [START_ROUTE]: start,
    [STATUS_ROUTE]: status,
  })
  return {
    calls,
    statusCalls: () => calls.filter((c) => c.url === STATUS_URL),
    startCalls: () =>
      calls.filter((c) => c.method === 'POST' && c.url === START_URL),
  }
}

/** Runs the call to completion, firing every timer it sets. */
async function settle<T>(pending: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync()
  return pending
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('runExtract', () => {
  it('polls once a second until the job succeeds and returns the final status', async () => {
    const times: number[] = []
    const next = statusSequence('RUNNING', 'RUNNING', 'SUCCEEDED')
    const { statusCalls, startCalls } = stubExtract((call, init) => {
      times.push(Date.now())
      return next(call, init)
    })

    const nice = createNiceConnection(connectionOptions())
    const res = await settle(nice.runExtract(extract))

    expect(res).toStrictEqual({ success: true, data: statusBody('SUCCEEDED') })
    expect(startCalls()).toHaveLength(1)
    expect(statusCalls()).toHaveLength(3)
    expect(times[1] - times[0]).toBe(1000)
    expect(times[2] - times[1]).toBe(1000)
  })

  it('honours poll.intervalMs and poll.maxAttempts', async () => {
    const times: number[] = []
    const next = statusSequence('RUNNING')
    const { statusCalls } = stubExtract((call, init) => {
      times.push(Date.now())
      return next(call, init)
    })

    const nice = createNiceConnection(connectionOptions())
    const res = await settle(
      nice.runExtract({ ...extract, poll: { intervalMs: 10, maxAttempts: 3 } })
    )

    expect(res).toStrictEqual({
      success: false,
      error: `Error in runExtract: job ${JOB_ID} did not finish within 3 checks`,
      code: 'POLL_EXHAUSTED',
    })
    expect(statusCalls()).toHaveLength(3)
    expect(times[1] - times[0]).toBe(10)
    expect(times[2] - times[1]).toBe(10)
  })

  it('gives up after 30 checks by default', async () => {
    const times: number[] = []
    const next = statusSequence('RUNNING')
    const { statusCalls } = stubExtract((call, init) => {
      times.push(Date.now())
      return next(call, init)
    })

    const nice = createNiceConnection(connectionOptions())
    const res = await settle(nice.runExtract(extract))

    expect(res).toStrictEqual({
      success: false,
      error: `Error in runExtract: job ${JOB_ID} did not finish within 30 checks`,
      code: 'POLL_EXHAUSTED',
    })
    expect(statusCalls()).toHaveLength(30)
    expect(times[29] - times[0]).toBe(29 * 1000)
  })

  it('returns JOB_FAILED with the status and messageError when the job fails', async () => {
    const { statusCalls } = stubExtract(() =>
      json(statusBody('FAILED', { messageError: 'boom' }))
    )

    const nice = createNiceConnection(connectionOptions())
    const res = await settle(nice.runExtract(extract))

    expect(res).toStrictEqual({
      success: false,
      error: `Error in runExtract: job ${JOB_ID} ended with status 'FAILED': boom`,
      code: 'JOB_FAILED',
      details: { status: 'FAILED', messageError: 'boom' },
    })
    expect(statusCalls()).toHaveLength(1)
  })

  it('returns ABORTED at once when the signal aborts between checks', async () => {
    const { statusCalls } = stubExtract(statusSequence('RUNNING'))
    const controller = new AbortController()

    const nice = createNiceConnection(connectionOptions())
    const pending = nice.runExtract({ ...extract, signal: controller.signal })
    await vi.advanceTimersByTimeAsync(500)
    expect(statusCalls()).toHaveLength(1)

    controller.abort()
    // No timer is advanced: the pending wait must end on the abort itself.
    const res = await pending

    expect(res).toStrictEqual({
      success: false,
      error: 'Error in runExtract: the call was aborted',
      code: 'ABORTED',
    })
    await vi.advanceTimersByTimeAsync(5000)
    expect(statusCalls()).toHaveLength(1)
  })

  it.each([
    [
      { intervalMs: -1 },
      `Error in runExtract: 'poll.intervalMs' must be a non-negative integer of milliseconds`,
    ],
    [
      { maxAttempts: 0 },
      `Error in runExtract: 'poll.maxAttempts' must be a positive integer`,
    ],
    ['x', `Error in runExtract: 'poll' must be an object`],
  ])(
    'refuses poll %j with INVALID_REQUEST before any request',
    async (poll, error) => {
      const { calls } = stubExtract(statusSequence('SUCCEEDED'))

      const nice = createNiceConnection(connectionOptions())
      const res = await settle(
        nice.runExtract({ ...extract, poll: poll as RunExtractOptions['poll'] })
      )

      expect(res).toStrictEqual({
        success: false,
        error,
        code: 'INVALID_REQUEST',
      })
      expect(calls).toHaveLength(0)
    }
  )

  it('returns a failed start as is, without checking the status', async () => {
    const { statusCalls, startCalls } = stubExtract(
      statusSequence('SUCCEEDED'),
      () => text('boom', { status: 500 })
    )

    const nice = createNiceConnection(connectionOptions())
    const res = await settle(nice.runExtract(extract))

    expect(res).toStrictEqual({
      success: false,
      error: 'Error in startExtract: HTTP 500: boom',
      code: 'HTTP',
      status: 500,
      details: 'boom',
    })
    expect(startCalls()).toHaveLength(1)
    expect(statusCalls()).toHaveLength(0)
  })

  it('stops polling and returns HTTP when a status check fails', async () => {
    let n = 0
    const { statusCalls } = stubExtract(() =>
      n++ === 0 ? json(statusBody('RUNNING')) : text('down', { status: 500 })
    )

    const nice = createNiceConnection(connectionOptions())
    const res = await settle(nice.runExtract(extract))

    expect(res).toStrictEqual({
      success: false,
      error: 'Error in getExtractStatus: HTTP 500: down',
      code: 'HTTP',
      status: 500,
      details: 'down',
    })
    expect(statusCalls()).toHaveLength(2)
  })

  it("prefixes its own failures with 'Error in runExtract: '", async () => {
    const nice = createNiceConnection(connectionOptions())

    stubExtract(statusSequence('RUNNING'))
    const exhausted = await settle(
      nice.runExtract({ ...extract, poll: { intervalMs: 0, maxAttempts: 1 } })
    )
    stubExtract(statusSequence('CANCELLED'))
    const failed = await settle(nice.runExtract(extract))
    stubExtract(statusSequence('SUCCEEDED'))
    const invalid = await settle(
      nice.runExtract({ ...extract, poll: { maxAttempts: 1.5 } })
    )

    for (const res of [exhausted, failed, invalid]) {
      expect(res.success).toBe(false)
      if (!res.success) expect(res.error).toMatch(/^Error in runExtract: /)
    }
    expect(
      [exhausted, failed, invalid].map((r) => !r.success && r.code)
    ).toEqual(['POLL_EXHAUSTED', 'JOB_FAILED', 'INVALID_REQUEST'])
  })
})
