import type {
  ConnectionContext,
  Failure,
  NiceConnectionOptions,
  RequestOptions,
  Result,
  TokenCache,
} from './types.js'
import { resolveOptions, type ResolvedOptions } from './options.js'
import { toFailure } from './errors.js'
import { success } from './result.js'
import { execute } from './nice/index.js'
import { safeParseTokenResponse, type TokenResponse } from './utils/parsers.js'

/** Refresh the token this long before NICE says it expires. */
const REFRESH_MARGIN_MS = 60_000

/**
 * Requests an access token with the password grant. Resolves with a
 * {@link Result}; never throws or rejects.
 * @see https://developer.niceincontact.com/API/AuthenticationAPI#/Token/getToken
 */
async function requestToken(
  options: ResolvedOptions,
  request: RequestOptions
): Promise<Result<TokenResponse>> {
  try {
    const { clientId, clientSecret, username, password } = options.credentials
    const body = new URLSearchParams({
      grant_type: 'password',
      client_id: clientId,
      client_secret: clientSecret,
      username,
      password,
    })
    const response = await execute({
      options,
      request,
      route: '/auth/token',
      body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      auth: false,
    })
    return success(safeParseTokenResponse(response))
  } catch (error) {
    return toFailure('getToken', error)
  }
}

function createTokenCache(options: ResolvedOptions): TokenCache {
  let value: string | undefined
  let expiresAt = 0
  let inflight: Promise<Result<string>> | undefined

  return {
    get(request) {
      if (value !== undefined && Date.now() < expiresAt) {
        return Promise.resolve(success(value))
      }
      // A call cancelled before it started sends nothing, not even the credentials.
      if (request?.signal?.aborted) return Promise.resolve(abortedFailure())
      // Shared by every concurrent caller, so it must not carry one caller's
      // signal; each caller stops waiting on its own signal instead.
      inflight ??= requestToken(options, { timeout: request?.timeout })
        .then((res): Result<string> => {
          if (!res.success) return res
          const { accessToken, expiresIn } = res.data
          value = accessToken
          if (expiresIn === undefined) {
            // NICE sent no usable `expires_in`: keep the token until a 401
            // makes the transport invalidate it.
            expiresAt = Number.POSITIVE_INFINITY
          } else {
            const lifetime = expiresIn * 1000
            // For very short lifetimes keep at least half of it.
            const margin = Math.min(REFRESH_MARGIN_MS, lifetime / 2)
            expiresAt = Date.now() + lifetime - margin
          }
          return success(accessToken)
        })
        .finally(() => {
          inflight = undefined
        })
      return untilAborted(inflight, request?.signal)
    },
    invalidate() {
      value = undefined
      expiresAt = 0
    },
  }
}

/** The failure a caller gets when its signal aborts before the token arrives. */
function abortedFailure(): Failure {
  return {
    success: false,
    error: 'Error in getToken: the token request was aborted',
    code: 'ABORTED',
  }
}

/** Resolves with `promise`, or with an ABORTED failure as soon as `signal` aborts. */
function untilAborted(
  promise: Promise<Result<string>>,
  signal: AbortSignal | undefined
): Promise<Result<string>> {
  if (!signal) return promise
  const aborted = abortedFailure()
  if (signal.aborted) return Promise.resolve(aborted)
  return new Promise((resolve) => {
    const onAbort = () => resolve(aborted)
    signal.addEventListener('abort', onAbort, { once: true })
    void promise.then((result) => {
      signal.removeEventListener('abort', onAbort)
      resolve(result)
    })
  })
}

/**
 * Creates the state shared between actions on one connection: the cached access token.
 * `createNiceConnection` calls this for you. Pass one context to several standalone
 * factories so they share one token.
 * @param options The connection's options. Validated at once.
 * @returns A {@link ConnectionContext}.
 * @throws {TypeError} When `options` are malformed.
 */
export function createConnectionContext(
  options: NiceConnectionOptions
): ConnectionContext {
  const resolved = resolveOptions(options)
  return { tokens: createTokenCache(resolved) }
}
