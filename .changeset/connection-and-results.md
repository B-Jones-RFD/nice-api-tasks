---
'@b-jones-rfd/nice-api-tasks': minor
---

A connection that holds your credentials, and actions that return a `Result` instead of throwing.

- **`createNiceConnection(options)`**: binds every action to one CXone API host (`baseUrl`) and one set of credentials. The access token is fetched on first use, shared between actions and concurrent calls, refreshed before it expires, and fetched again once after a 401.
- **Results**: every action resolves to `Result<T>` (`{ success: true, data }` or `{ success: false, error, code, status?, details?, retryAfterMs? }`) and never throws or rejects. Branch on `code`: `HTTP`, `AUTH`, `INVALID_REQUEST`, `TIMEOUT`, `ABORTED`, `NETWORK`, `PARSE`, `JOB_FAILED`, `POLL_EXHAUSTED` or `UNKNOWN`.
- **Standalone factories**: `getToken`, `startExtract`, `getExtractStatus`, `runExtract` and `getExtractData` are each `factory(connectionOptions, context?)`, returning the action. Pass one `createConnectionContext(options)` to several factories to share a token.
- **Per-call `timeout` and `signal`**: every action accepts them. The timeout covers the whole response, and the default is 30 seconds (connection option `timeout`).
- **Retry**: opt in with the connection's `retry` option. Only reads (`getExtractStatus`) are retried, with full-jitter backoff and `Retry-After` honoured. `isTransientFailure` is the default predicate.
- **Polling**: `runExtract` and `getExtractData` take `poll: { intervalMs?, maxAttempts? }` (defaults 1000 ms and 30 checks) and stop as soon as `signal` aborts.
- **New exports**: `createNiceConnection`, `createConnectionContext`, `validateNiceOptions`, `isTransientFailure`, `NiceApiError`, and the types `Result`, `Success`, `Failure`, `FailureCode`, `NiceConnectionOptions`, `NiceConnection`, `ConnectionContext`, `RequestOptions`, `RetryOptions`, `PollOptions`, `StartExtractOptions`, `GetExtractStatusOptions`, `RunExtractOptions`, `ActionFactory` and the action types.

**Breaking changes**

- **Credentials move to the connection.** Remove `accessToken` from every call, and stop passing credentials to `getToken`. Create a connection with `createNiceConnection({ baseUrl, clientId, clientSecret, username, password })` and call its methods.
- **`baseUrl` is required.** Pass your region's API host, for example `'https://api-na1.niceincontact.com'` (it was hard-coded before). It must be `https:`, with no path and no user info. Malformed connection options throw a `TypeError` when the connection is created.
- **Actions return a `Result`.** Replace `try`/`catch` around a call with a check of `result.success`, and read the value from `result.data`.
- **The functions are factories.** `getToken(options)` becomes `getToken(connectionOptions)(callOptions)`, and likewise for each action. Or use the connection's methods.
- **`Action` is removed.** Use `ActionFactory` and the action types (`GetTokenAction` and so on).
- **A failed extract job is a failure.** `runExtract` used to resolve with a job that ended in a status other than `SUCCEEDED`. It now resolves `{ success: false, code: 'JOB_FAILED' }`, and a job still running after the last check is `POLL_EXHAUSTED`.
- **`getToken` returns the cached token.** Call `context.tokens.invalidate()` (or wait for expiry) if you need a fresh one.
- **The extract file must be `https:`.** `getExtractData` refuses any other file URL (`INVALID_REQUEST`) and sends no credentials with the download. An empty file is now a success with `data: ''` instead of an error.
