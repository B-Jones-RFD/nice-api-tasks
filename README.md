[![CI](https://github.com/B-Jones-RFD/nice-api-tasks/actions/workflows/main.yml/badge.svg?branch=main)](https://github.com/B-Jones-RFD/nice-api-tasks/actions/workflows/main.yml)
[![npm version](https://img.shields.io/npm/v/%40b-jones-rfd%2Fnice-api-tasks?style=flat-square)](https://www.npmjs.com/package/@b-jones-rfd/nice-api-tasks)
[![npm unpacked size](https://img.shields.io/npm/unpacked-size/%40b-jones-rfd%2Fnice-api-tasks?style=flat-square)](https://www.npmjs.com/package/@b-jones-rfd/nice-api-tasks)
[![node](https://img.shields.io/node/v/%40b-jones-rfd%2Fnice-api-tasks?style=flat-square)](https://nodejs.org)
[![code style: prettier](https://img.shields.io/badge/code_style-prettier-ff69b4.svg?style=flat-square)](https://github.com/prettier/prettier)

# NICE API Tasks

A typed Node.js client for common NICE CXone (inContact) API tasks: OAuth
token management and the Data Extraction API (start a job, poll it, download
the file). Every call returns a typed `Result` instead of throwing.

## Requirements

- **Node.js 22.12 or later.** The package is ESM only; from 22.12, CommonJS projects can `require()` it too.
- **TypeScript (optional):** any release from the last two years.
- **NICE CXone:** the Authentication API's password grant (`POST /auth/token` on your region's API host), and Data Extraction API v1 (`/data-extraction/v1/jobs`). Not supported: other CXone APIs, region discovery (you pass `baseUrl`), and refresh tokens (the connection requests a new token instead).
- Nothing else. There are no runtime dependencies.

## Installation

```sh
npm i @b-jones-rfd/nice-api-tasks
# or
pnpm add @b-jones-rfd/nice-api-tasks
# or
yarn add @b-jones-rfd/nice-api-tasks
```

## Quick start

```ts
import { createNiceConnection } from '@b-jones-rfd/nice-api-tasks'

const nice = createNiceConnection({
  baseUrl: 'https://api-na1.niceincontact.com',
  clientId: process.env.NICE_CLIENT_ID!,
  clientSecret: process.env.NICE_CLIENT_SECRET!,
  username: process.env.NICE_USERNAME!,
  password: process.env.NICE_PASSWORD!,
})

// Write: start a job. Read: check it.
const job = await nice.startExtract({
  entityName: 'contacts',
  version: '4',
  startDate: '2026-11-01',
  endDate: '2026-11-02',
})
if (!job.success) throw new Error(job.error)
const status = await nice.getExtractStatus({ jobId: job.data })
if (status.success) console.log(status.data.jobStatus.status)

// Or the whole workflow: start, poll, download.
const file = await nice.getExtractData({
  entityName: 'contacts',
  version: '4',
  startDate: '2026-11-01',
  endDate: '2026-11-02',
})
if (file.success) console.log(file.data)
else console.error(file.code, file.error)
```

More examples are in [`examples/basic.ts`](examples/basic.ts).

## Usage

### Connection

`createNiceConnection(options)` binds every action to one CXone API host and
one set of credentials. It performs no network I/O: the access token is
fetched on first use and shared by every action on the connection. The token
is refreshed 60 seconds before NICE's `expires_in`, and a 401 fetches a new
token and resends the request once. It throws a `TypeError` naming the option
for malformed options, so a misconfiguration fails at startup.

| Option         | Type           | Required | Default | Description                                                                                                                          |
| -------------- | -------------- | -------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `baseUrl`      | `string`       | Yes      |         | Your region's CXone API host, e.g. `https://api-na1.niceincontact.com`. An https origin with no path; credentials only ever go here. |
| `clientId`     | `string`       | Yes      |         | OAuth client ID.                                                                                                                     |
| `clientSecret` | `string`       | Yes      |         | OAuth client secret. Read it from the environment.                                                                                   |
| `username`     | `string`       | Yes      |         | User name, or access key ID, for the password grant.                                                                                 |
| `password`     | `string`       | Yes      |         | Password, or access key secret. Read it from the environment.                                                                        |
| `timeout`      | `number`       | No       | `30000` | Per-request timeout, in milliseconds.                                                                                                |
| `retry`        | `RetryOptions` | No       | Off     | Retry transient failures on reads. See below.                                                                                        |

### Standalone actions

Each action is also exported as a factory taking the same options, plus an
optional context: `startExtract(options, context?)` returns the action. Pass
one `createConnectionContext(options)` to several factories so they share a
token:

```ts
import {
  createConnectionContext,
  getExtractStatus,
  startExtract,
} from '@b-jones-rfd/nice-api-tasks'

const context = createConnectionContext(options)
const start = startExtract(options, context)
const status = getExtractStatus(options, context)
```

### Per-call options

Every action takes an optional `timeout`, a positive integer of milliseconds
that overrides the connection's, and a `signal` to cancel the call. A
malformed value is an `INVALID_REQUEST` failure, and nothing is sent.

### Results

Every action resolves to `Result<T>`: `{ success: true, data }` or a
`Failure` `{ success: false, error, code, status?, details?, retryAfterMs? }`.
Branch on `code`, never on the `error` text.

| `code`            | Meaning                                                                             |
| ----------------- | ----------------------------------------------------------------------------------- |
| `HTTP`            | NICE answered with a non-2xx status other than 401/403. See `status` and `details`. |
| `AUTH`            | 401 or 403, or the token request was refused.                                       |
| `INVALID_REQUEST` | The call was refused before anything was sent (malformed per-call options).         |
| `TIMEOUT`         | The request took longer than `timeout`.                                             |
| `ABORTED`         | The call was cancelled through `signal`.                                            |
| `NETWORK`         | DNS, connection or TLS failure before a response arrived.                           |
| `PARSE`           | NICE answered 2xx but the body was not in the expected shape.                       |
| `JOB_FAILED`      | A data extract job ended in a status other than `SUCCEEDED`.                        |
| `POLL_EXHAUSTED`  | A data extract job was still running after `poll.maxAttempts` checks.               |
| `UNKNOWN`         | Anything else.                                                                      |

### Retrying transient failures

Retry is off unless `retry` is set; `{}` turns on the defaults.
`retry: { retries?, baseDelayMs?, maxDelayMs?, retryOn? }` defaults to
`retries: 2`, `baseDelayMs: 200`, `maxDelayMs: 5000` and `isTransientFailure`
as `retryOn`, which retries `NETWORK`, `TIMEOUT` and HTTP 429, 502, 503 and 504. Delays use exponential backoff with full jitter.

Only `getExtractStatus`, a read, is retried. `startExtract` and the token
request never are. `Retry-After` is honoured, and retrying stops when that
wait exceeds `maxDelayMs`.

### Data extracts

`runExtract` and `getExtractData` start a job and poll its status until it
ends. Both take `poll: { intervalMs?, maxAttempts? }`, which defaults to one
check every 1000 ms, up to 30 checks. A job ending in any status other than
`SUCCEEDED` is a `JOB_FAILED` failure, and one still running after the last
check is `POLL_EXHAUSTED`.

`getExtractData` then downloads the file from the URL NICE returns. That URL
may be on a storage host rather than `baseUrl`, so it must be https, and it
is fetched with **no** credentials.

For entity names and versions, see NICE's
[Data Extraction API help](https://help.nice-incontact.com/content/recording/dataextractionapi.htm).

## API

Full generated reference:
**[b-jones-rfd.github.io/nice-api-tasks](https://b-jones-rfd.github.io/nice-api-tasks/)**.

| Action             | Required options                                | `data`                     |
| ------------------ | ----------------------------------------------- | -------------------------- |
| `getToken`         | none                                            | `string`, the access token |
| `startExtract`     | `entityName`, `version`, `startDate`, `endDate` | `string`, the job ID       |
| `getExtractStatus` | `jobId`                                         | `ExtractStatusResponse`    |
| `runExtract`       | as `startExtract`, plus optional `poll`         | `ExtractStatusResponse`    |
| `getExtractData`   | as `runExtract`                                 | `string`, the file text    |

Also exported: `createNiceConnection`, `createConnectionContext`,
`validateNiceOptions`, `isTransientFailure` and `NiceApiError`.

## Contributing

This is a personal project maintained for my own work and is not accepting
contributions. Bug reports via
[issues](https://github.com/B-Jones-RFD/nice-api-tasks/issues) are welcome;
security problems go through [private reporting](SECURITY.md).

If you want to build it locally:

```sh
pnpm install
pnpm dev        # vitest in watch mode
pnpm run ci     # lint, test, build, package checks
pnpm run docs   # generate the API reference into docs/
```

## Versioning

[SemVer](https://semver.org/). See the [CHANGELOG](CHANGELOG.md) for release notes and breaking changes.

## License

[MIT](LICENSE)
