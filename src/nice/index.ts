import type { ConnectionContext, RequestOptions } from '../types.js'
import type { ResolvedOptions } from '../options.js'
import {
  InvalidRequestError,
  ManagedTokenError,
  NiceApiError,
  ResponseParseError,
} from '../errors.js'

type ExecuteConfig = {
  /** Resolved connection options: `baseUrl` and the default `timeout`. */
  options: ResolvedOptions
  /** Shared per-connection state. Required unless `auth` is `false`. */
  context?: ConnectionContext
  /** Per-call `timeout` and `signal`, already checked by the action. */
  request: RequestOptions
  /** Absolute path on `baseUrl`, e.g. `'/data-extraction/v1/jobs'`. */
  route: string
  /** Present → POST. A string is sent as JSON. */
  body?: string | URLSearchParams
  /** Extra headers, e.g. `Content-Type` for the token form. */
  headers?: Record<string, string>
  /** Sends the managed bearer token. `false` only for the token request itself. @defaultValue `true` */
  auth?: boolean
}

/**
 * Decodes a successful response by its media type. JSON (and `+json`) is
 * parsed from text; anything else is returned as text.
 */
async function decodeBody(response: Response): Promise<unknown> {
  const mediaType = (response.headers.get('content-type') ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase()

  if (mediaType === 'application/json' || mediaType.endsWith('+json')) {
    const text = await response.text()
    try {
      return JSON.parse(text) as unknown
    } catch (error) {
      throw new ResponseParseError(
        `Response body is not valid JSON: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
  if (
    mediaType.startsWith('text/') ||
    mediaType === 'application/csv' ||
    mediaType === 'application/tsv' ||
    mediaType === 'application/xml'
  ) {
    return response.text()
  }
  // Every NICE response this package reads (JSON, CSV extract files) is text,
  // so an unknown or missing media type is read as text rather than as bytes.
  return response.text()
}

function timeoutError(ms: number): Error {
  const error = new Error(`Request timed out after ${ms} ms`)
  error.name = 'TimeoutError'
  return error
}

/** An error `classify` reads as ABORTED (or TIMEOUT for a TimeoutError reason), keeping the caller's reason as `cause`. */
function abortError(reason: unknown): Error {
  if (reason instanceof Error && reason.name === 'TimeoutError') return reason
  const message =
    reason instanceof Error
      ? reason.message
      : typeof reason === 'string'
        ? reason
        : 'Request was aborted'
  const error = new Error(message, { cause: reason })
  error.name = 'AbortError'
  return error
}

/** Resolves `route` on `baseUrl` and refuses any other origin, so credentials never leave the host. */
function resolveResource(options: ResolvedOptions, route: string): URL {
  const origin = options.baseUrl.origin
  const resource = new URL(route, options.baseUrl)
  // A route starting with '//' or carrying a scheme would resolve to another host.
  if (resource.origin !== origin)
    throw new InvalidRequestError(
      `Refusing to send a request to '${resource.origin}'; expected '${origin}'`
    )
  return resource
}

async function getToken(
  context: ConnectionContext,
  request: RequestOptions
): Promise<string> {
  const token = await context.tokens.get(request)
  if (!token.success) throw new ManagedTokenError(token)
  return token.data
}

/** One HTTP round trip. Throws on non-2xx, timeout or abort. */
async function send(
  config: ExecuteConfig,
  resource: URL,
  token: string | undefined
): Promise<unknown> {
  const { options, request, body } = config
  const timeout = request.timeout ?? options.timeout
  const { signal } = request

  if (signal?.aborted) throw abortError(signal.reason)

  const headers = new Headers(config.headers)
  if (token !== undefined) headers.set('Authorization', `Bearer ${token}`)

  const init: RequestInit = { method: 'GET', headers }
  if (body !== undefined) {
    if (typeof body === 'string')
      headers.set('Content-Type', 'application/json')
    init.method = 'POST'
    init.body = body
  }

  const controller = new AbortController()
  init.signal = controller.signal
  let timedOut = false
  const onAbort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeout)

  try {
    const response = await fetch(resource, init)
    if (response.ok) return await decodeBody(response)
    const text = await response.text()
    throw new NiceApiError(
      response.status,
      text.length > 0 ? text : response.statusText,
      response.headers.get('retry-after')
    )
  } catch (error) {
    if (controller.signal.aborted) {
      if (timedOut) throw timeoutError(timeout)
      throw abortError(signal?.reason)
    }
    throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * Performs one request against the CXone API. GET when `body` is absent, POST
 * otherwise. Throws {@link NiceApiError} for a non-2xx response,
 * {@link ResponseParseError} for an undecodable 2xx body, an error named
 * `TimeoutError` when `timeout` elapses before the whole body is read, an
 * `AbortError` when `request.signal` aborts, {@link InvalidRequestError} when
 * `route` resolves outside `baseUrl`'s origin, and {@link ManagedTokenError}
 * when no token can be had.
 *
 * With auth, a 401 invalidates the cached token and the request is sent once
 * more with a new one. This is the only automatic resend, and it also applies
 * to writes, because the request was refused before NICE acted on it. Internal.
 */
export async function execute(config: ExecuteConfig): Promise<unknown> {
  const resource = resolveResource(config.options, config.route)
  if (config.auth === false) return send(config, resource, undefined)

  const { context, request } = config
  if (!context)
    throw new Error('A ConnectionContext is required for an authorized request')

  try {
    return await send(config, resource, await getToken(context, request))
  } catch (error) {
    if (error instanceof NiceApiError && error.status === 401) {
      context.tokens.invalidate()
      return send(config, resource, await getToken(context, request))
    }
    throw error
  }
}
