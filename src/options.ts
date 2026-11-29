import type { NiceConnectionOptions, RetryOptions } from './types.js'

// 30 s per request, so a stalled server can't hang a caller indefinitely.
const DEFAULT_TIMEOUT_MS = 30_000

/** Connection options with defaults applied. Internal. */
export type ResolvedOptions = {
  /** The origin every request and the token request go to. */
  baseUrl: URL
  credentials: {
    clientId: string
    clientSecret: string
    username: string
    password: string
  }
  timeout: number
  retry: RetryOptions | undefined
}

/**
 * Describes a rejected value for an error message. Strings are quoted,
 * numbers are reported as themselves and anything else by its type. Secrets
 * give their type only, so a credential is never echoed.
 */
function got(value: unknown, secret = false): string {
  if (value === null) return 'null'
  if (secret) return typeof value
  if (typeof value === 'string') return `'${value}'`
  if (typeof value === 'number') return String(value)
  return Array.isArray(value) ? 'array' : typeof value
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Checks the shape of connection options and throws a `TypeError` naming the
 * first bad option and the value it got (never a secret's value). Catches a
 * misconfiguration at startup rather than as a failed request on the first
 * call.
 *
 * @param options The options to check.
 * @throws {TypeError} When an option is missing or malformed.
 */
export function validateNiceOptions(options: NiceConnectionOptions): void {
  if (!isPlainObject(options))
    throw new TypeError(
      `NiceConnectionOptions must be an object (got ${got(options)})`
    )
  const { baseUrl, timeout, retry } = options

  if (typeof baseUrl !== 'string')
    throw new TypeError(
      `NiceConnectionOptions.baseUrl must be a string (got ${got(baseUrl)})`
    )
  let parsed: URL
  try {
    parsed = new URL(baseUrl)
  } catch {
    throw new TypeError(
      `NiceConnectionOptions.baseUrl must be an absolute URL (got ${got(baseUrl)})`
    )
  }
  if (parsed.protocol !== 'https:')
    throw new TypeError(
      `NiceConnectionOptions.baseUrl must use https: (got '${parsed.protocol}')`
    )
  // User info would be sent as Basic credentials alongside the bearer token.
  if (parsed.username !== '' || parsed.password !== '')
    throw new TypeError(
      'NiceConnectionOptions.baseUrl must not contain user info (got a URL with user info); set username and password instead'
    )
  // CXone API routes are absolute, so a base path would be dropped silently.
  if (parsed.pathname !== '/' && parsed.pathname !== '')
    throw new TypeError(
      `NiceConnectionOptions.baseUrl must be an origin with no path (got path '${parsed.pathname}')`
    )

  for (const key of [
    'clientId',
    'clientSecret',
    'username',
    'password',
  ] as const) {
    const value: unknown = options[key]
    if (typeof value !== 'string' || value.length === 0)
      throw new TypeError(
        `NiceConnectionOptions.${key} must be a non-empty string (got ${got(
          value,
          key === 'clientSecret' || key === 'password'
        )})`
      )
  }

  if (
    timeout !== undefined &&
    (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout <= 0)
  )
    throw new TypeError(
      `NiceConnectionOptions.timeout must be a positive integer of milliseconds (got ${got(timeout)})`
    )

  if (retry !== undefined) {
    if (!isPlainObject(retry))
      throw new TypeError(
        `NiceConnectionOptions.retry must be an object (got ${got(retry)})`
      )
    for (const key of ['retries', 'baseDelayMs', 'maxDelayMs'] as const) {
      const value: unknown = retry[key]
      if (
        value !== undefined &&
        (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
      )
        throw new TypeError(
          `NiceConnectionOptions.retry.${key} must be a finite non-negative number (got ${got(value)})`
        )
    }
    if (retry.retryOn !== undefined && typeof retry.retryOn !== 'function')
      throw new TypeError(
        `NiceConnectionOptions.retry.retryOn must be a function (got ${got(retry.retryOn)})`
      )
  }
}

/** Validates `options` and applies the defaults. Internal. */
export function resolveOptions(
  options: NiceConnectionOptions
): ResolvedOptions {
  validateNiceOptions(options)
  const { clientId, clientSecret, username, password } = options
  return {
    baseUrl: new URL(options.baseUrl),
    credentials: { clientId, clientSecret, username, password },
    timeout: options.timeout ?? DEFAULT_TIMEOUT_MS,
    retry: options.retry,
  }
}
