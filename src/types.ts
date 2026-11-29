/**
 * Public types for `@b-jones-rfd/nice-api-tasks`.
 *
 * Every action resolves to a {@link Result} and never throws: check
 * `result.success` to narrow to {@link Success} or {@link Failure}.
 *
 * @module
 */

/** Successful action result. The payload is in `data`. */
export type Success<T> = { success: true; data: T }

/**
 * Classification of a {@link Failure}. Branch on this rather than on the
 * `error` text.
 *
 * - `HTTP`: NICE answered with a non-2xx status other than 401/403. See `status` and `details`.
 * - `AUTH`: 401 or 403, or the token request was refused.
 * - `INVALID_REQUEST`: the call was refused before anything was sent (malformed per-call options).
 * - `TIMEOUT`: the request took longer than `timeout`.
 * - `ABORTED`: the call was cancelled through `signal`.
 * - `NETWORK`: DNS, connection or TLS failure before a response arrived.
 * - `PARSE`: NICE answered 2xx but the body was not in the expected shape.
 * - `JOB_FAILED`: a data extract job ended in a status other than `SUCCEEDED`.
 * - `POLL_EXHAUSTED`: a data extract job was still running after `poll.maxAttempts` checks.
 * - `UNKNOWN`: anything else.
 */
export type FailureCode =
  | 'HTTP'
  | 'AUTH'
  | 'INVALID_REQUEST'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'NETWORK'
  | 'PARSE'
  | 'JOB_FAILED'
  | 'POLL_EXHAUSTED'
  | 'UNKNOWN'

/** Failed action result. */
export type Failure = {
  success: false
  /** `Error in <action>: …`, for logging. Never contains credentials or tokens. */
  error: string
  /** What went wrong. Branch on this, not on `error`. */
  code: FailureCode
  /** HTTP status, for `HTTP` and `AUTH` failures. */
  status?: number
  /** NICE's own error body, parsed when it is JSON, else the text. */
  details?: unknown
  /** How long NICE asked clients to wait, from a `Retry-After` header, when present. The retry logic honours it. */
  retryAfterMs?: number
}

/**
 * Discriminated union returned by every action.
 *
 * @example
 * const res = await connection.startExtract({ entityName: 'contacts', version: '4', startDate, endDate })
 * if (res.success) console.log('Job', res.data)
 * else console.error(res.code, res.error)
 */
export type Result<T> = Success<T> | Failure

/**
 * Opt-in retry for read actions. Writes are never retried automatically.
 * Delays use exponential backoff with full jitter:
 * `random(0, min(maxDelayMs, baseDelayMs * 2^(attempt - 1)))`. When NICE
 * sent `Retry-After`, that wait is used instead; if it exceeds `maxDelayMs`,
 * retrying stops and the failure is returned with `retryAfterMs` set.
 */
export type RetryOptions = {
  /** Extra attempts after the first failure. @defaultValue `2` */
  retries?: number
  /** Base delay in milliseconds. @defaultValue `200` */
  baseDelayMs?: number
  /** Upper bound on a single delay, including a server-requested `Retry-After`. @defaultValue `5000` */
  maxDelayMs?: number
  /**
   * Decides whether a failed attempt is retried. `attempt` is 1-based. The
   * default retries transient failures (`NETWORK`, `TIMEOUT`, and `HTTP` 429,
   * 502, 503 and 504). `ABORTED` is never retried.
   */
  retryOn?: (failure: Failure, attempt: number) => boolean
}

/** How a workflow polls a data extract job. */
export type PollOptions = {
  /** Delay between status checks, in milliseconds. @defaultValue `1000` */
  intervalMs?: number
  /** Give up after this many status checks. @defaultValue `30` */
  maxAttempts?: number
}

/** Where to connect and how to authenticate. */
export type NiceConnectionOptions = {
  /**
   * The CXone API host for your region, e.g.
   * `'https://api-na1.niceincontact.com'`. Must be `https:`. Credentials and
   * tokens are only ever sent to this origin.
   */
  baseUrl: string
  /** OAuth client ID. */
  clientId: string
  /** OAuth client secret. Read it from the environment rather than hard-coding it. */
  clientSecret: string
  /** User name, or access key ID, for the password grant. */
  username: string
  /** Password, or access key secret. Read it from the environment rather than hard-coding it. */
  password: string
  /** Per-request timeout in milliseconds. @defaultValue `30000` */
  timeout?: number
  /**
   * Retries transient failures on reads. Off unless set; `{}` turns on the
   * defaults.
   * @example
   * retry: { retries: 3, baseDelayMs: 500 }
   */
  retry?: RetryOptions
}

/** Options every action takes. */
export type RequestOptions = {
  /** Overrides the connection's `timeout` for this call. Must be a positive integer. */
  timeout?: number
  /**
   * Cancels the call, which then fails with `ABORTED`.
   * @example
   * connection.getToken({ signal: AbortSignal.timeout(5000) })
   */
  signal?: AbortSignal
}

/** Options for {@link NiceConnection.startExtract}. */
export type StartExtractOptions = RequestOptions & {
  /** Data extraction entity, e.g. `'contacts'`. */
  entityName: string
  /** Entity version, e.g. `'4'`. */
  version: string
  /** ISO 8601 start of the range. */
  startDate: string
  /** ISO 8601 end of the range. */
  endDate: string
}

/** Options for {@link NiceConnection.getExtractStatus}. */
export type GetExtractStatusOptions = RequestOptions & {
  /** Job ID from `startExtract`. */
  jobId: string
}

/** Options for {@link NiceConnection.runExtract} and {@link NiceConnection.getExtractData}. */
export type RunExtractOptions = StartExtractOptions & {
  /** How the job is polled until it ends. One check per second, up to 30 checks, when omitted. */
  poll?: PollOptions
}

/** A data extract job's status, as NICE reports it. */
export type ExtractStatusResponse = {
  /** The job's current state. */
  jobStatus: {
    /** Job ID. */
    id: string
    /** Job status, e.g. `'RUNNING'` or `'SUCCEEDED'`. */
    status: string
    /** Where the job's output is, once it has some. */
    result: {
      /** URL of the extract file. */
      url: string
      /** NICE's error message for a failed job, else `null`. */
      messageError: string | null
    }
  }
}

/**
 * State shared between actions on one connection: the cached access token.
 * Create it with `createConnectionContext`.
 */
export interface ConnectionContext {
  /** Internal token cache. Its shape can change in any release. @internal */
  readonly tokens: TokenCache
}

/**
 * Access token cache held by a {@link ConnectionContext}.
 * @internal
 */
export type TokenCache = {
  /** Resolves with a valid access token, fetching one if needed. One in-flight fetch is shared by concurrent callers. */
  get(request?: RequestOptions): Promise<Result<string>>
  /** Drops the cached token, so the next `get` fetches a new one. */
  invalidate(): void
}

/**
 * Creates an action bound to one connection. Pass the same `context` to
 * several factories to share one cached token between them; when omitted the
 * action keeps its own.
 * @param options - Host, credentials, timeout and retry for the action.
 * @param context - Shared per-connection state; a fresh one when omitted.
 * @returns The bound action.
 * @throws {TypeError} When `options` are malformed.
 */
export type ActionFactory<TAction> = (
  options: NiceConnectionOptions,
  context?: ConnectionContext
) => TAction

/** Signature of {@link NiceConnection.getToken}. */
export type GetTokenAction = (
  options?: RequestOptions | null
) => Promise<Result<string>>

/** Signature of {@link NiceConnection.startExtract}. */
export type StartExtractAction = (
  options: StartExtractOptions
) => Promise<Result<string>>

/** Signature of {@link NiceConnection.getExtractStatus}. */
export type GetExtractStatusAction = (
  options: GetExtractStatusOptions
) => Promise<Result<ExtractStatusResponse>>

/** Signature of {@link NiceConnection.runExtract}. */
export type RunExtractAction = (
  options: RunExtractOptions
) => Promise<Result<ExtractStatusResponse>>

/** Signature of {@link NiceConnection.getExtractData}. */
export type GetExtractDataAction = (
  options: RunExtractOptions
) => Promise<Result<string>>

/** Every action, bound to one CXone API host. Create it with `createNiceConnection`. */
export type NiceConnection = {
  /**
   * Returns the access token the connection uses, fetching it with the
   * password grant, or refreshing it, when the cached one is missing or
   * expired. Concurrent calls share one token request.
   *
   * @param options An optional per-call `timeout` and `signal`.
   * @returns `data` is the access token. A refused token request is an
   *   `AUTH` failure; `TIMEOUT`, `ABORTED`, `NETWORK`, `HTTP` and `PARSE`
   *   are also possible.
   * @example
   * const res = await connection.getToken()
   * if (!res.success) console.error(res.code, res.error)
   */
  getToken: GetTokenAction
  /**
   * Starts a data extract job for one entity and date range, and returns its
   * job ID. It is a write, so it is not retried, even when `retry` is set.
   *
   * @param options `entityName`, `version`, `startDate` and `endDate`
   *   (required), plus `timeout` and `signal`.
   * @returns `data` is the job ID. `INVALID_REQUEST` means the options were
   *   malformed and nothing was sent; `AUTH`, `HTTP`, `TIMEOUT`, `ABORTED`,
   *   `NETWORK` and `PARSE` are also possible.
   * @example
   * const job = await connection.startExtract({
   *   entityName: 'contacts',
   *   version: '4',
   *   startDate: '2026-11-01T00:00:00Z',
   *   endDate: '2026-11-02T00:00:00Z',
   * })
   * if (job.success) console.log('Job', job.data)
   */
  startExtract: StartExtractAction
  /**
   * Reads a data extract job's current status. It is a read, so it is
   * retried on transient failures when the connection's `retry` is set.
   *
   * @param options `jobId` (required), plus `timeout` and `signal`.
   * @returns `data` is the job's {@link ExtractStatusResponse}, whatever its
   *   status. `INVALID_REQUEST`, `AUTH`, `HTTP`, `TIMEOUT`, `ABORTED`,
   *   `NETWORK` and `PARSE` are possible.
   * @example
   * const status = await connection.getExtractStatus({ jobId })
   * if (status.success) console.log(status.data.jobStatus.status)
   */
  getExtractStatus: GetExtractStatusAction
  /**
   * Starts a data extract job and polls its status until it ends, waiting
   * `poll.intervalMs` between checks.
   *
   * @param options The {@link StartExtractOptions}, plus `poll`.
   * @returns `data` is the final {@link ExtractStatusResponse} of a job that
   *   succeeded. `JOB_FAILED` means the job ended in a status other than
   *   `SUCCEEDED`; `POLL_EXHAUSTED` means it was still running after
   *   `poll.maxAttempts` checks. Any failure from `startExtract` or
   *   `getExtractStatus` is returned as is.
   * @example
   * const res = await connection.runExtract({ entityName: 'contacts', version: '4', startDate, endDate, poll: { intervalMs: 2000 } })
   * if (res.success) console.log(res.data.jobStatus.result.url)
   */
  runExtract: RunExtractAction
  /**
   * Runs a data extract job as {@link NiceConnection.runExtract} does, then
   * downloads the extract file as text.
   *
   * @param options The {@link StartExtractOptions}, plus `poll`.
   * @returns `data` is the extract file's contents. The failures of
   *   `runExtract` are possible, plus `HTTP`, `TIMEOUT`, `ABORTED` and
   *   `NETWORK` from the download.
   * @example
   * const csv = await connection.getExtractData({ entityName: 'contacts', version: '4', startDate, endDate })
   * if (csv.success) await writeFile('contacts.csv', csv.data)
   */
  getExtractData: GetExtractDataAction
}
