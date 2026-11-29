/**
 * Type-checks the built package as a caller on the oldest supported TypeScript
 * would see it (pnpm run check:types-floor, after pnpm run build). Use every
 * export at least once, so each published declaration is checked.
 */
import * as pkg from '@b-jones-rfd/nice-api-tasks'
import {
  getToken,
  getExtractData,
  getExtractStatus,
  runExtract,
  startExtract,
  type Action,
  type ExtractStatusResponse,
} from '@b-jones-rfd/nice-api-tasks'

export const exports = pkg

export const fns = [
  getToken,
  getExtractData,
  getExtractStatus,
  runExtract,
  startExtract,
] as const

// Action<TConfig, TResponse>, filled with getToken's real config and response.
export const token: Action<
  {
    clientId: string
    clientSecret: string
    username: string
    password: string
  },
  string
> = getToken

// ExtractStatusResponse is what getExtractStatus resolves to.
export const status: Action<
  { jobId: string; accessToken: string },
  ExtractStatusResponse
> = getExtractStatus

export type Types = [
  Action<{ jobId: string; accessToken: string }, ExtractStatusResponse>,
  ExtractStatusResponse,
]
