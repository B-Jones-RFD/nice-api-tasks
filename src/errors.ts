import type { Failure, FailureCode } from './types.js'

/**
 * Thrown by the internal transport when NICE answers with a non-2xx status.
 * Actions convert it into a {@link Failure}; it is exported only so its
 * shape can be reused, not because user code should catch it.
 */
export class NiceApiError extends Error {
  readonly name = 'NiceApiError'
  /** HTTP status of the response. */
  readonly status: number
  /** The response body as text. */
  readonly body: string
  /** The body parsed as JSON when it parses, else the text; `undefined` when empty. */
  readonly details: unknown
  /** Milliseconds the server asked clients to wait (`Retry-After`), if sent. */
  readonly retryAfterMs: number | undefined

  constructor(status: number, body: string, retryAfter?: string | null) {
    super(body.length > 0 ? body : `HTTP ${status}`)
    this.status = status
    this.body = body
    this.details = parseJson(body)
    this.retryAfterMs = parseRetryAfter(retryAfter)
  }
}

function parseJson(body: string): unknown {
  if (body.length === 0) return undefined
  try {
    return JSON.parse(body) as unknown
  } catch {
    // Gateways answer with HTML or plain text; keep it so the caller can see why.
    return body
  }
}

/**
 * Thrown by the transport when a managed access token could not be obtained.
 * Carries the token's {@link Failure} so `toFailure` can surface it. Internal.
 */
export class ManagedTokenError extends Error {
  readonly name = 'ManagedTokenError'
  readonly failure: Failure

  constructor(failure: Failure) {
    super(failure.error)
    this.failure = failure
  }
}

/** Thrown when a 2xx body is not in the expected shape. Maps to `PARSE`. Internal. */
export class ResponseParseError extends Error {
  readonly name = 'ResponseParseError'
}

/**
 * Thrown when a call is refused before anything was sent. Maps to
 * `INVALID_REQUEST`. Internal.
 */
export class InvalidRequestError extends Error {
  readonly name = 'InvalidRequestError'
}

/**
 * Thrown by a workflow when a data extract job did not succeed. Carries
 * `JOB_FAILED` or `POLL_EXHAUSTED` and optional `details`. Internal.
 */
export class JobError extends Error {
  readonly name = 'JobError'
  readonly code: Extract<FailureCode, 'JOB_FAILED' | 'POLL_EXHAUSTED'>
  readonly details: unknown

  constructor(
    code: Extract<FailureCode, 'JOB_FAILED' | 'POLL_EXHAUSTED'>,
    message: string,
    details?: unknown
  ) {
    super(message)
    this.code = code
    this.details = details
  }
}

/**
 * Parses a `Retry-After` header: either delay-seconds or an HTTP date.
 * Returns milliseconds (never negative), or `undefined` when absent or
 * invalid. Internal.
 */
export function parseRetryAfter(
  value: string | null | undefined,
  now: number = Date.now()
): number | undefined {
  if (value === undefined || value === null) return undefined
  const text = value.trim()
  if (/^\d+$/.test(text)) return Number(text) * 1000
  const date = Date.parse(text)
  if (Number.isNaN(date)) return undefined
  return Math.max(0, date - now)
}

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
])

/** Maps anything thrown inside an action to a {@link FailureCode}. Internal. */
export function classify(error: unknown): FailureCode {
  if (error instanceof NiceApiError) {
    return error.status === 401 || error.status === 403 ? 'AUTH' : 'HTTP'
  }
  if (error instanceof ResponseParseError) return 'PARSE'
  if (error instanceof InvalidRequestError) return 'INVALID_REQUEST'
  if (error instanceof JobError) return error.code
  if (error instanceof ManagedTokenError) return error.failure.code
  if (typeof error !== 'object' || error === null) return 'UNKNOWN'
  const { name, code, cause } = error as {
    name?: unknown
    code?: unknown
    cause?: unknown
  }
  if (name === 'TimeoutError') return 'TIMEOUT'
  if (name === 'AbortError' || code === 'ABORT_ERR') return 'ABORTED'
  if (code === 'ETIMEDOUT') return 'TIMEOUT'
  if (typeof code === 'string') {
    if (NETWORK_CODES.has(code)) return 'NETWORK'
    if (
      /^(ERR_TLS_|ERR_SSL_|UNABLE_TO_|SELF_SIGNED|CERT_|DEPTH_ZERO)/.test(code)
    )
      return 'NETWORK'
  }
  // `fetch` wraps socket errors: TypeError('fetch failed', { cause })
  if (name === 'TypeError' && cause !== undefined) {
    const inner = classify(cause)
    return inner === 'UNKNOWN' ? 'NETWORK' : inner
  }
  return 'UNKNOWN'
}

function describe(error: unknown): string {
  if (error instanceof NiceApiError) {
    return error.body.length > 0
      ? `HTTP ${error.status}: ${error.body}`
      : `HTTP ${error.status}`
  }
  if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause
    if (error.message === 'fetch failed' && cause instanceof Error)
      return cause.message
    return error.message
  }
  return String(error)
}

/**
 * Converts anything thrown inside an action into a {@link Failure}, prefixed
 * `Error in <action>:` and classified by {@link FailureCode}. Messages carry
 * only NICE's response or the error's own text, never the request body,
 * credentials or tokens. Internal.
 */
export function toFailure(action: string, error: unknown): Failure {
  if (error instanceof ManagedTokenError) {
    return {
      ...error.failure,
      error: `Error in ${action}: could not obtain an access token: ${error.failure.error}`,
    }
  }
  const failure: Failure = {
    success: false,
    error: `Error in ${action}: ${describe(error)}`,
    code: classify(error),
  }
  if (error instanceof NiceApiError) {
    failure.status = error.status
    if (error.details !== undefined) failure.details = error.details
    if (error.retryAfterMs !== undefined)
      failure.retryAfterMs = error.retryAfterMs
  }
  if (error instanceof JobError && error.details !== undefined) {
    failure.details = error.details
  }
  return failure
}
