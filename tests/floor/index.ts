/**
 * Type-checks the built package as a caller on the oldest supported TypeScript
 * would see it (pnpm run check:types-floor, after pnpm run build). Use every
 * export at least once, so each published declaration is checked. Nothing here
 * performs I/O: creating a connection, a context or an action sends nothing.
 */
import * as pkg from '@b-jones-rfd/nice-api-tasks'
import {
  createNiceConnection,
  createConnectionContext,
  validateNiceOptions,
  isTransientFailure,
  NiceApiError,
  getToken,
  startExtract,
  getExtractStatus,
  runExtract,
  getExtractData,
  type ActionFactory,
  type ConnectionContext,
  type ExtractStatusResponse,
  type Failure,
  type FailureCode,
  type GetExtractDataAction,
  type GetExtractStatusAction,
  type GetExtractStatusOptions,
  type GetTokenAction,
  type NiceConnection,
  type NiceConnectionOptions,
  type PollOptions,
  type RequestOptions,
  type Result,
  type RetryOptions,
  type RunExtractAction,
  type RunExtractOptions,
  type StartExtractAction,
  type StartExtractOptions,
  type Success,
  type TokenCache,
} from '@b-jones-rfd/nice-api-tasks'

export const exports = pkg

const retry: RetryOptions = {
  retries: 2,
  baseDelayMs: 200,
  maxDelayMs: 5000,
  retryOn: (failure: Failure, attempt: number) =>
    attempt < 3 && isTransientFailure(failure),
}

export const options: NiceConnectionOptions = {
  baseUrl: 'https://api-na1.niceincontact.com',
  clientId: 'client-id',
  clientSecret: 'client-secret',
  username: 'user',
  password: 'password',
  timeout: 30_000,
  retry,
}

validateNiceOptions(options)

export const context: ConnectionContext = createConnectionContext(options)
export const tokens: TokenCache = context.tokens

export const connection: NiceConnection = createNiceConnection(options)

// Each standalone factory, sharing one context, matches the connection's method.
export const factories: {
  getToken: ActionFactory<GetTokenAction>
  startExtract: ActionFactory<StartExtractAction>
  getExtractStatus: ActionFactory<GetExtractStatusAction>
  runExtract: ActionFactory<RunExtractAction>
  getExtractData: ActionFactory<GetExtractDataAction>
} = { getToken, startExtract, getExtractStatus, runExtract, getExtractData }

export const bound: NiceConnection = {
  getToken: getToken(options, context),
  startExtract: startExtract(options, context),
  getExtractStatus: getExtractStatus(options, context),
  runExtract: runExtract(options, context),
  getExtractData: getExtractData(options),
}

export const request: RequestOptions = { timeout: 5000 }
export const poll: PollOptions = { intervalMs: 1000, maxAttempts: 30 }

export const start: StartExtractOptions = {
  entityName: 'contacts',
  version: '4',
  startDate: '2026-11-01T00:00:00Z',
  endDate: '2026-11-02T00:00:00Z',
  ...request,
}
export const status: GetExtractStatusOptions = { jobId: 'job-1', ...request }
export const run: RunExtractOptions = { ...start, poll }

export const code: FailureCode = 'JOB_FAILED'
export const failed: Failure = {
  success: false,
  error: 'Error in runExtract: job job-1 ended with status FAILED',
  code,
}
export const transient: boolean = isTransientFailure({
  success: false,
  error: 'Error in getExtractStatus: HTTP 503',
  code: 'HTTP',
  status: 503,
})

export const ok: Success<ExtractStatusResponse> = {
  success: true,
  data: {
    jobStatus: {
      id: 'job-1',
      status: 'SUCCEEDED',
      result: { url: 'https://example.com/file.csv', messageError: null },
    },
  },
}
export const result: Result<ExtractStatusResponse> = ok

export const apiError = new NiceApiError(503, '', '2')
export const apiStatus: number = apiError.status
export const apiRetryAfter: number | undefined = apiError.retryAfterMs
