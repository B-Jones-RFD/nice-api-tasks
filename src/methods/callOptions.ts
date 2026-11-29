import { InvalidRequestError } from '../errors.js'

/** Whether `value` is a plain object (not `null` or an array). Internal. */
export function isPlainObject(
  value: unknown
): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Refuses malformed options every action takes, before any I/O and before
 * retry reads them. `null` and `undefined` mean no options. Internal.
 *
 * @returns The options as an object (`{}` for `null` or `undefined`).
 * @throws {InvalidRequestError} When the options are not an object, or
 *   `timeout` or `signal` is malformed.
 */
export function checkCallOptions(call: unknown): Record<string, unknown> {
  if (call === null || call === undefined) return {}
  if (!isPlainObject(call))
    throw new InvalidRequestError('The call options must be an object')
  const { timeout, signal } = call
  // Zero would turn the timeout off, letting a stalled server hang the call.
  if (
    timeout !== undefined &&
    (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout <= 0)
  )
    throw new InvalidRequestError(
      `'timeout' must be a positive integer of milliseconds`
    )
  if (signal !== undefined && !(signal instanceof AbortSignal))
    throw new InvalidRequestError(`'signal' must be an AbortSignal`)
  return call
}

/**
 * Refuses a required string option that is missing or empty. Internal.
 *
 * @returns The option's value.
 * @throws {InvalidRequestError} When the option is not a non-empty string.
 */
export function requireString(
  call: Record<string, unknown>,
  name: string
): string {
  const value = call[name]
  if (typeof value !== 'string' || value.length === 0)
    throw new InvalidRequestError(`'${name}' must be a non-empty string`)
  return value
}

/**
 * Refuses malformed `poll` options for a workflow, before anything is sent.
 * `undefined` means the defaults. Internal.
 *
 * @throws {InvalidRequestError} When `poll` is not a plain object, or
 *   `intervalMs` is not a non-negative integer, or `maxAttempts` is not a
 *   positive integer.
 */
export function checkPollOptions(value: unknown): void {
  if (value === undefined) return
  if (!isPlainObject(value))
    throw new InvalidRequestError(`'poll' must be an object`)
  const { intervalMs, maxAttempts } = value
  if (
    intervalMs !== undefined &&
    (typeof intervalMs !== 'number' ||
      !Number.isInteger(intervalMs) ||
      intervalMs < 0)
  )
    throw new InvalidRequestError(
      `'poll.intervalMs' must be a non-negative integer of milliseconds`
    )
  if (
    maxAttempts !== undefined &&
    (typeof maxAttempts !== 'number' ||
      !Number.isInteger(maxAttempts) ||
      maxAttempts <= 0)
  )
    throw new InvalidRequestError(
      `'poll.maxAttempts' must be a positive integer`
    )
}
