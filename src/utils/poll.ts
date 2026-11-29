import type { PollOptions } from '../types.js'

/** Once a second: a short interval returns soon after a job finishes. */
export const DEFAULT_POLL_INTERVAL_MS = 1000
/** 30 checks at the default interval is 30 seconds, as before 0.4. */
export const DEFAULT_POLL_MAX_ATTEMPTS = 30

/**
 * Applies the defaults to caller-supplied {@link PollOptions}. The options
 * are checked by `checkPollOptions` first; anything out of range still falls
 * back to the default. Internal.
 */
export function resolvePoll(options: PollOptions | undefined): {
  intervalMs: number
  maxAttempts: number
} {
  const intervalMs = options?.intervalMs ?? DEFAULT_POLL_INTERVAL_MS
  const maxAttempts = options?.maxAttempts ?? DEFAULT_POLL_MAX_ATTEMPTS
  return {
    intervalMs:
      Number.isFinite(intervalMs) && intervalMs >= 0
        ? intervalMs
        : DEFAULT_POLL_INTERVAL_MS,
    maxAttempts:
      Number.isFinite(maxAttempts) && maxAttempts >= 1
        ? Math.floor(maxAttempts)
        : DEFAULT_POLL_MAX_ATTEMPTS,
  }
}

type PollProps<T> = {
  /** Performs one attempt. */
  fn: () => Promise<T>
  /**
   * Returns `true` when polling should stop and `result` be returned: the job
   * ended, or the attempt failed in a way that is pointless to repeat.
   */
  done: (result: T) => boolean
  /** Delay between attempts, in milliseconds. */
  intervalMs: number
  /** Upper bound on attempts; the last result is returned when it is reached. */
  maxAttempts: number
  /** Stops polling at once when it aborts; the last result is returned. */
  signal?: AbortSignal
}

/** Waits `ms`, or less when `signal` aborts first. Never rejects. */
function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Calls `fn` until `done(result)` or `maxAttempts`, waiting `intervalMs`
 * between attempts; resolves with the last result. Stops early when `signal`
 * aborts, so the caller must check `signal.aborted` itself. Never rejects
 * unless `fn` does. Internal.
 */
export async function poll<T>({
  fn,
  done,
  intervalMs,
  maxAttempts,
  signal,
}: PollProps<T>): Promise<T> {
  const attempts = Math.max(1, maxAttempts)
  let result = await fn()
  for (let attempt = 1; attempt < attempts && !done(result); attempt++) {
    await sleep(intervalMs, signal)
    if (signal?.aborted) break
    result = await fn()
  }
  return result
}
