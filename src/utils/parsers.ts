import { ResponseParseError } from '../errors.js'
import type { ExtractStatusResponse } from '../types.js'

/** An access token and how long it lives. Internal. */
export type TokenResponse = {
  /** The bearer token. */
  accessToken: string
  /** Seconds the token lives, when NICE sent a positive finite `expires_in`. */
  expiresIn: number | undefined
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * Checks a token response. Internal.
 *
 * @throws {ResponseParseError} When `access_token` is missing or not a string.
 */
export function safeParseTokenResponse(response: unknown): TokenResponse {
  if (
    isObject(response) &&
    typeof response.access_token === 'string' &&
    response.access_token.length > 0
  ) {
    const expires = response.expires_in
    const expiresIn =
      typeof expires === 'number' && Number.isFinite(expires) && expires > 0
        ? expires
        : undefined
    return { accessToken: response.access_token, expiresIn }
  }
  throw new ResponseParseError(
    'Incorrect response format; unable to parse token'
  )
}

/**
 * Checks a start-extract response: the job ID, as a non-empty string. Internal.
 *
 * @throws {ResponseParseError} When the response is not a non-empty string.
 */
export function safeParseStartExtract(response: unknown): string {
  if (typeof response === 'string' && response.length > 0) return response
  throw new ResponseParseError(
    'Incorrect response format; unable to parse Job ID'
  )
}

/**
 * Checks an extract status response. Internal.
 *
 * @throws {ResponseParseError} When the response is not an {@link ExtractStatusResponse}.
 */
export function safeParseExtractStatus(
  response: unknown
): ExtractStatusResponse {
  if (isObject(response)) {
    const jobStatus = response.jobStatus
    if (
      isObject(jobStatus) &&
      typeof jobStatus.id === 'string' &&
      typeof jobStatus.status === 'string' &&
      isObject(jobStatus.result) &&
      typeof jobStatus.result.url === 'string' &&
      (typeof jobStatus.result.messageError === 'string' ||
        jobStatus.result.messageError === null)
    )
      return response as ExtractStatusResponse
  }
  throw new ResponseParseError(
    'Incorrect response format; unable to parse extract status response'
  )
}
