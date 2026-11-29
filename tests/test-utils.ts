/**
 * Shared builders for the action tests: connection options, response
 * builders, NICE response bodies and a routing `fetch` stub. Nothing here
 * reaches the network: `stubFetch` replaces global `fetch` and never calls
 * the real one.
 *
 * @example
 * import { afterEach, expect, it, vi } from 'vitest'
 * import { createNiceConnection } from '../src/index.js'
 * import { connectionOptions, json, stubFetch, tokenBody } from './test-utils.js'
 *
 * afterEach(() => {
 *   vi.unstubAllGlobals()
 * })
 *
 * it('returns the access token', async () => {
 *   const { calls } = stubFetch({
 *     'POST /auth/token': () => json(tokenBody('token-1')),
 *   })
 *   const res = await createNiceConnection(connectionOptions()).getToken()
 *   expect(res).toStrictEqual({ success: true, data: 'token-1' })
 *   expect(calls).toHaveLength(1)
 * })
 */
import { onTestFinished, vi } from 'vitest'
import type { NiceConnectionOptions } from '../src/index.js'

/** The fake CXone API host every test connects to. It is not a real host. */
export const BASE_URL = 'https://api-test.niceincontact.example'

/** The job ID `statusBody` reports. Route a status check with `'GET /data-extraction/v1/jobs/' + JOB_ID`. */
export const JOB_ID = 'job-1'

/** The extract file URL `statusBody` reports by default. It is on another fake host than `BASE_URL`, as a presigned storage URL is. Use it as a route key for the download. */
export const FILE_URL = 'https://files-test.niceincontact.example/extract.csv'

/**
 * Connection options pointing at {@link BASE_URL}. Nothing here is a real
 * credential. No `timeout` or `retry` is set unless `overrides` sets one.
 * @param overrides Options to replace or add, e.g. `{ retry: {} }`.
 * @returns Valid {@link NiceConnectionOptions}.
 */
export function connectionOptions(
  overrides: Partial<NiceConnectionOptions> = {}
): NiceConnectionOptions {
  return {
    baseUrl: BASE_URL,
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    username: 'test-user',
    password: 'test-password',
    ...overrides,
  }
}

/**
 * A JSON response. Status 200 and `content-type: application/json; charset=utf-8`
 * unless `init` sets them.
 * @param body Serialized with `JSON.stringify`. Pass a string to send a JSON string, e.g. a job ID.
 * @param init Status, status text and headers.
 */
export function json(body: unknown, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers)
  if (!headers.has('content-type'))
    headers.set('content-type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { ...init, headers })
}

/**
 * A text response, e.g. an extract file, an error page or a malformed JSON
 * body (`text('{', { contentType: 'application/json' })`). Status 200 unless
 * `init` sets it.
 * @param body The response body, sent as is.
 * @param init Status, status text and headers, plus `contentType` (default `text/plain`), which wins over a `content-type` in `headers`.
 */
export function text(
  body: string,
  init: ResponseInit & { contentType?: string } = {}
): Response {
  const { contentType = 'text/plain', ...rest } = init
  const headers = new Headers(rest.headers)
  headers.set('content-type', contentType)
  return new Response(body, { ...rest, headers })
}

/**
 * The token endpoint's success body:
 * `{ access_token, token_type: 'Bearer', expires_in }`.
 * @param accessToken The token. @defaultValue `'token-1'`
 * @param expiresIn Seconds the token lives. @defaultValue `3600`. Passing
 *   `undefined` explicitly leaves `expires_in` out of the body, as when NICE
 *   sends no lifetime.
 */
export function tokenBody(
  accessToken = 'token-1',
  ...rest: [expiresIn?: number | undefined]
): unknown {
  const expiresIn = rest.length === 0 ? 3600 : rest[0]
  return expiresIn === undefined
    ? { access_token: accessToken, token_type: 'Bearer' }
    : { access_token: accessToken, token_type: 'Bearer', expires_in: expiresIn }
}

/**
 * A data extract status body for job {@link JOB_ID}, in the shape of
 * `ExtractStatusResponse`.
 * @param status The job status, e.g. `'RUNNING'`, `'SUCCEEDED'` or `'FAILED'`.
 * @param overrides `url` (default {@link FILE_URL}) and `messageError` (default `null`).
 */
export function statusBody(
  status: string,
  overrides: { url?: string; messageError?: string | null } = {}
): unknown {
  return {
    jobStatus: {
      id: JOB_ID,
      status,
      result: {
        url: overrides.url ?? FILE_URL,
        messageError:
          overrides.messageError === undefined ? null : overrides.messageError,
      },
    },
  }
}

/** One recorded call to the stubbed fetch. */
export type Call = {
  /** The full request URL (`href`), query string included. */
  url: string
  /** The upper-case HTTP method, `'GET'` when none was given. */
  method: string
  /** The request headers. Header names are case-insensitive: use `headers.get('authorization')`. */
  headers: Headers
  /** The request body as text (a form body is its `URLSearchParams` string), or `undefined` when none was sent. */
  body: string | undefined
}

/** Handles one stubbed request. Return a Response, or throw (or reject) to simulate a network error. */
export type RouteHandler = (
  call: Call,
  init: RequestInit
) => Response | Promise<Response>

function bodyText(body: RequestInit['body']): string | undefined {
  if (body === undefined || body === null) return undefined
  if (typeof body === 'string') return body
  if (body instanceof URLSearchParams) return body.toString()
  throw new TypeError(
    `stubFetch: unsupported request body type '${Object.prototype.toString.call(body)}'`
  )
}

function toCall(input: string | URL | Request, init: RequestInit): Call {
  const request = input instanceof Request ? input : undefined
  const url = request ? request.url : new URL(input as string | URL).href
  return {
    url,
    method: (init.method ?? request?.method ?? 'GET').toUpperCase(),
    headers: new Headers(init.headers ?? request?.headers),
    body: bodyText(init.body),
  }
}

/** Rejects with `signal.reason` as soon as `signal` aborts, as real fetch does. */
function untilAborted(
  promise: Promise<Response>,
  signal: AbortSignal | null | undefined
): Promise<Response> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (response) => {
        signal.removeEventListener('abort', onAbort)
        resolve(response)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      }
    )
  })
}

/**
 * Stubs global `fetch` with a router and records every call, in order.
 *
 * Route keys are `'<METHOD> <pathname>'` (e.g. `'POST /auth/token'` or
 * `'GET /data-extraction/v1/jobs/job-1'`; the query string is ignored), or
 * a full URL (e.g. {@link FILE_URL}) for the file download, which matches
 * any method. The method-and-path key is tried first. A handler is called
 * once per request, so a sequence of responses is a closure over a counter
 * or a `vi.fn()` with `mockReturnValueOnce`.
 *
 * The stub honours `init.signal`: when it aborts, the call rejects with the
 * signal's reason, as real fetch does. A handler that never settles
 * (`() => new Promise<Response>(() => {})`) therefore models a stalled
 * server for the timeout and abort tests.
 *
 * A request no route matches rejects with an error naming the request and
 * the routes, and also fails the running test when it ends, so a missing
 * route cannot pass as an expected failure.
 *
 * Restore the real fetch with `vi.unstubAllGlobals()` in `afterEach`.
 * @param routes Handlers by route key.
 * @returns `calls`, every request made, matched or not.
 */
export function stubFetch(routes: Record<string, RouteHandler>): {
  calls: Call[]
} {
  const calls: Call[] = []
  const unmatched: string[] = []

  try {
    onTestFinished(() => {
      if (unmatched.length > 0)
        throw new Error(
          `stubFetch: ${unmatched.length} request(s) matched no route: ${unmatched.join(', ')}`
        )
    })
  } catch {
    // Called outside a running test (e.g. at suite level): the unmatched
    // request still rejects, but cannot fail the test on its own.
  }

  const stub = (
    input: string | URL | Request,
    init: RequestInit = {}
  ): Promise<Response> => {
    let call: Call
    try {
      call = toCall(input, init)
    } catch (error) {
      return Promise.reject(error)
    }
    calls.push(call)

    const pathKey = `${call.method} ${new URL(call.url).pathname}`
    const handler = routes[pathKey] ?? routes[call.url]
    if (!handler) {
      unmatched.push(`'${pathKey}' (${call.url})`)
      return Promise.reject(
        new Error(
          `stubFetch: no route for '${pathKey}' (${call.url}). Routes: ${
            Object.keys(routes)
              .map((key) => `'${key}'`)
              .join(', ') || 'none'
          }`
        )
      )
    }

    // A handler that throws synchronously rejects, like a failed fetch.
    const response = Promise.resolve().then(() => handler(call, init))
    return untilAborted(response, init.signal)
  }

  vi.stubGlobal('fetch', stub)
  return { calls }
}

/**
 * A fetch rejection like Node's for a socket failure:
 * `TypeError('fetch failed')` whose `cause` is an Error carrying `code`.
 * Throw it from a route handler to produce a `NETWORK` failure.
 * @param code The system error code. @defaultValue `'ECONNREFUSED'`
 */
export function networkError(code = 'ECONNREFUSED'): TypeError {
  const cause = Object.assign(new Error(`connect ${code}`), { code })
  return new TypeError('fetch failed', { cause })
}
