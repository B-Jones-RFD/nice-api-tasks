import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createNiceConnection,
  type Failure,
  type FailureCode,
  type Result,
} from '../src/index.js'
import {
  BASE_URL,
  JOB_ID,
  type Call,
  type RouteHandler,
  connectionOptions,
  json,
  networkError,
  statusBody,
  stubFetch,
  text,
  tokenBody,
} from './test-utils.js'

const TOKEN = 'tok-3f9a1c7e'
const TOKEN_ROUTE = 'POST /auth/token'
const STATUS_PATH = `/data-extraction/v1/jobs/${JOB_ID}`
const STATUS_ROUTE = `GET ${STATUS_PATH}`

/** Routes the token request (always `TOKEN`, unless `token` is given) and the status check. */
function routes(
  status: RouteHandler,
  token: RouteHandler = () => json(tokenBody(TOKEN))
): Record<string, RouteHandler> {
  return { [TOKEN_ROUTE]: token, [STATUS_ROUTE]: status }
}

function tokenCalls(calls: Call[]): Call[] {
  return calls.filter((call) => new URL(call.url).pathname === '/auth/token')
}

function statusCalls(calls: Call[]): Call[] {
  return calls.filter((call) => new URL(call.url).pathname === STATUS_PATH)
}

/** Checks the failure's code, its `Error in getExtractStatus: ` prefix and that no token leaks into it. */
function expectFailure(
  res: Result<unknown>,
  code: FailureCode,
  tokens: string[] = [TOKEN]
): Failure {
  if (res.success) throw new Error(`expected a ${code} failure, got success`)
  expect(res.code).toBe(code)
  expect(res.error).toMatch(/^Error in getExtractStatus: /)
  for (const token of tokens) expect(res.error).not.toContain(token)
  return res
}

/** A never-settling response, as from a stalled server. */
function stalled(): Promise<Response> {
  return new Promise<Response>(() => {})
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('transport: decoding', () => {
  it('decodes a JSON body whose content type carries a charset', async () => {
    stubFetch(
      routes(() =>
        json(statusBody('SUCCEEDED'), {
          headers: { 'content-type': 'application/json; charset=utf-8' },
        })
      )
    )
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID })
    expect(res).toStrictEqual({ success: true, data: statusBody('SUCCEEDED') })
  })

  it('fails with PARSE when a JSON body does not parse', async () => {
    stubFetch(routes(() => text('{', { contentType: 'application/json' })))
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID })
    expectFailure(res, 'PARSE')
  })
})

describe('transport: HTTP errors', () => {
  it('fails with HTTP and the parsed JSON body as details', async () => {
    const body = { error: 'internal', message: 'boom' }
    stubFetch(routes(() => json(body, { status: 500 })))
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID })
    const failure = expectFailure(res, 'HTTP')
    expect(failure.status).toBe(500)
    expect(failure.details).toStrictEqual(body)
  })

  it('fails with HTTP and the text as details when the body is HTML', async () => {
    const page = '<html><body>Bad Gateway</body></html>'
    stubFetch(
      routes(() => text(page, { status: 502, contentType: 'text/html' }))
    )
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID })
    const failure = expectFailure(res, 'HTTP')
    expect(failure.status).toBe(502)
    expect(failure.details).toBe(page)
  })

  it('fails with AUTH on 403 without refreshing the token', async () => {
    const { calls } = stubFetch(
      routes(() => json({ error: 'forbidden' }, { status: 403 }))
    )
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID })
    const failure = expectFailure(res, 'AUTH')
    expect(failure.status).toBe(403)
    expect(tokenCalls(calls)).toHaveLength(1)
    expect(statusCalls(calls)).toHaveLength(1)
  })
})

describe('transport: 401 refresh', () => {
  it('fetches a new token and resends once after a 401', async () => {
    const tokens = ['tok-first-1a2b', 'tok-second-3c4d']
    let tokenCount = 0
    let statusCount = 0
    const { calls } = stubFetch(
      routes(
        () =>
          statusCount++ === 0
            ? json({ error: 'invalid_token' }, { status: 401 })
            : json(statusBody('RUNNING')),
        () => json(tokenBody(tokens[tokenCount++]))
      )
    )
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID })

    expect(res).toStrictEqual({ success: true, data: statusBody('RUNNING') })
    expect(tokenCalls(calls)).toHaveLength(2)
    const sent = statusCalls(calls)
    expect(sent).toHaveLength(2)
    expect(sent[0].headers.get('authorization')).toBe(`Bearer ${tokens[0]}`)
    expect(sent[1].headers.get('authorization')).toBe(`Bearer ${tokens[1]}`)
  })

  it('fails with AUTH when the resent request is refused too', async () => {
    const tokens = ['tok-first-1a2b', 'tok-second-3c4d']
    let tokenCount = 0
    const { calls } = stubFetch(
      routes(
        () => json({ error: 'invalid_token' }, { status: 401 }),
        () => json(tokenBody(tokens[tokenCount++]))
      )
    )
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID })

    const failure = expectFailure(res, 'AUTH', tokens)
    expect(failure.status).toBe(401)
    expect(statusCalls(calls)).toHaveLength(2)
  })
})

describe('transport: Retry-After', () => {
  it('reads delay-seconds into retryAfterMs', async () => {
    stubFetch(
      routes(() =>
        text('Service Unavailable', {
          status: 503,
          headers: { 'retry-after': '2' },
        })
      )
    )
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID })
    const failure = expectFailure(res, 'HTTP')
    expect(failure.status).toBe(503)
    expect(failure.retryAfterMs).toBe(2000)
  })

  it('reads an HTTP date into retryAfterMs against the clock', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-01T12:00:00.000Z'))
    const retryAt = new Date('2026-03-01T12:00:07.000Z').toUTCString()
    stubFetch(
      routes(() =>
        text('Service Unavailable', {
          status: 503,
          headers: { 'retry-after': retryAt },
        })
      )
    )
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID })
    const failure = expectFailure(res, 'HTTP')
    expect(failure.retryAfterMs).toBe(7000)
  })
})

describe('transport: network, timeout and abort', () => {
  it('fails with NETWORK when fetch rejects with a socket error', async () => {
    stubFetch(
      routes(() => {
        throw networkError()
      })
    )
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID })
    expectFailure(res, 'NETWORK')
  })

  it('fails with TIMEOUT when the server never answers', async () => {
    stubFetch(routes(stalled))
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID, timeout: 50 })
    expectFailure(res, 'TIMEOUT')
  })

  it('fails with TIMEOUT when the body never finishes after the headers arrive', async () => {
    stubFetch(
      routes((_call, init) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"jobStatus":'))
            // Real fetch errors the body stream when its signal aborts.
            init.signal?.addEventListener(
              'abort',
              () => controller.error(init.signal?.reason),
              { once: true }
            )
          },
        })
        return new Response(body, {
          headers: { 'content-type': 'application/json' },
        })
      })
    )
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID, timeout: 50 })
    expectFailure(res, 'TIMEOUT')
  })

  it('fails with ABORTED when the signal aborts mid-request', async () => {
    const controller = new AbortController()
    const { calls } = stubFetch(
      routes(() => {
        controller.abort()
        return stalled()
      })
    )
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID, signal: controller.signal })
    expectFailure(res, 'ABORTED')
    expect(statusCalls(calls)).toHaveLength(1)
  })

  it('fails with ABORTED and sends nothing when the signal is already aborted', async () => {
    const { calls } = stubFetch(routes(() => json(statusBody('RUNNING'))))
    const res = await createNiceConnection(
      connectionOptions()
    ).getExtractStatus({ jobId: JOB_ID, signal: AbortSignal.abort() })
    expectFailure(res, 'ABORTED')
    expect(calls).toHaveLength(0)
  })

  it('fails with ABORTED and sends no status request when the token is cached and the signal is already aborted', async () => {
    const { calls } = stubFetch(routes(() => json(statusBody('RUNNING'))))
    const connection = createNiceConnection(connectionOptions())
    const warm = await connection.getExtractStatus({ jobId: JOB_ID })
    expect(warm.success).toBe(true)
    expect(calls).toHaveLength(2)

    const res = await connection.getExtractStatus({
      jobId: JOB_ID,
      signal: AbortSignal.abort(),
    })
    expectFailure(res, 'ABORTED')
    expect(calls).toHaveLength(2)
  })
})

describe('transport: request', () => {
  it('sends the bearer token once, to a URL under the base URL', async () => {
    const { calls } = stubFetch(routes(() => json(statusBody('RUNNING'))))
    await createNiceConnection(connectionOptions()).getExtractStatus({
      jobId: JOB_ID,
    })

    for (const call of calls)
      expect(call.url.startsWith(`${BASE_URL}/`)).toBe(true)
    expect(tokenCalls(calls)[0].headers.has('authorization')).toBe(false)
    expect(statusCalls(calls)).toHaveLength(1)
    const [status] = statusCalls(calls)
    expect(status.url).toBe(`${BASE_URL}${STATUS_PATH}`)
    expect(status.method).toBe('GET')
    expect(status.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
  })
})
