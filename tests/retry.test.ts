import { describe, expect, it } from 'vitest'
import {
  isTransientFailure,
  type Failure,
  type FailureCode,
} from '../src/index.js'

function failure(code: FailureCode, status?: number): Failure {
  const result: Failure = { success: false, error: 'Error in test: x', code }
  if (status !== undefined) result.status = status
  return result
}

describe('isTransientFailure', () => {
  it.each([
    ['NETWORK', undefined],
    ['TIMEOUT', undefined],
    ['HTTP', 429],
    ['HTTP', 502],
    ['HTTP', 503],
    ['HTTP', 504],
  ] as const)('is true for %s %s', (code, status) => {
    expect(isTransientFailure(failure(code, status))).toBe(true)
  })

  it.each([
    ['HTTP', 500],
    ['HTTP', 404],
    ['HTTP', undefined],
    ['AUTH', 401],
    ['PARSE', undefined],
    ['ABORTED', undefined],
    ['INVALID_REQUEST', undefined],
    ['JOB_FAILED', undefined],
    ['POLL_EXHAUSTED', undefined],
    ['UNKNOWN', undefined],
  ] as const)('is false for %s %s', (code, status) => {
    expect(isTransientFailure(failure(code, status))).toBe(false)
  })
})
