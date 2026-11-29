import type { Failure, FailureCode, Success } from './types.js'

/** Builds a {@link Success}. Internal. */
export function success<T>(data: T): Success<T> {
  return { success: true, data }
}

/** Builds a {@link Failure}. Internal. */
export function failure(error: string, code: FailureCode): Failure {
  return { success: false, error, code }
}
