# @b-jones-rfd/nice-api-tasks

## 0.4.2

### Patch Changes

- 4efce44: Documentation for the 0.4 API, and consistent option checks in `getToken`.

  - **README**: rewritten for the connection-based API, covering requirements, a quick start, the connection options, per-call options, the `FailureCode` table, retry, data extracts and the action table.
  - **SECURITY.md**: supports 0.4.x, and its scope notes describe how the connection holds credentials, the `baseUrl` origin check and the credential-free file download.
  - **`getToken` validates its options when given a context**: like the other factories, `getToken(options, context)` now throws a `TypeError` for malformed `options`. Before, it skipped the check when a context was passed.
  - **JSDoc**: the `getExtractStatus` reference links to its endpoint, and the `createNiceConnection` example runs as written.

## 0.4.1

### Patch Changes

- 7bc4ace: Fix: a call made with an already-aborted `signal` no longer sends a token request.

  - **Aborted calls send nothing**: before, an action called with an aborted signal and no cached token still posted the credentials to `/auth/token` (to the connection's own host) before resolving `ABORTED`. It now resolves `ABORTED` without any request.

## 0.4.0

### Minor Changes

- 621e8a0: A connection that holds your credentials, and actions that return a `Result` instead of throwing.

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

## 0.3.0

### Minor Changes

- b564240: ESM only, on Node 22.12 or later.

  - **ESM only**: the package now ships a single ES module build with an `exports` map. CommonJS projects on Node 22.12 or later can still `require()` it.
  - **Node 22.12**: `engines.node` is now `>=22.12.0`.
  - **Provenance**: releases are published from GitHub Actions with npm provenance.

  **Breaking changes**

  - The CommonJS build (`dist/index.js` as CJS) and the `module` field (`dist/index.mjs`) are gone. Import the package by name; `require('@b-jones-rfd/nice-api-tasks')` works on Node 22.12 or later.
  - Node 18 and 20 are no longer supported. Upgrade to Node 22.12 or later.

## 0.2.5

### Patch Changes

- 60d2dc2: Customer release command

## 0.2.4

### Patch Changes

- e553844: Remove pnpm git checks

## 0.2.3

### Patch Changes

- 6e83b7b: Update publishing configuration

## 0.2.2

### Patch Changes

- af661ca: Update publishing config
- b64dc5c: Update deployment config

## 0.2.1

### Patch Changes

- fec8c4e: Configure publishing

## 0.2.0

### Minor Changes

- c7c10ac: Added end to end data extract method

## 0.1.3

### Patch Changes

- 3a1a10d: Added runExtract method

## 0.1.2

### Patch Changes

- 2a2d266: Added getExtractStatus method

## 0.1.1

### Patch Changes

- a59edae: Added startDataExtract method

## 0.1.0

### Minor Changes

- 88c8cd5: Added getToken method

## 0.0.4

### Patch Changes

- 96d1b8e: Updated changeset config to public

## 0.0.3

### Patch Changes

- 158eec7: Resolved publishing error

## 0.0.2

### Patch Changes

- c8a2669: Initial commit
