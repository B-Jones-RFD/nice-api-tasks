---
'@b-jones-rfd/nice-api-tasks': patch
---

Documentation for the 0.4 API, and consistent option checks in `getToken`.

- **README**: rewritten for the connection-based API, covering requirements, a quick start, the connection options, per-call options, the `FailureCode` table, retry, data extracts and the action table.
- **SECURITY.md**: supports 0.4.x, and its scope notes describe how the connection holds credentials, the `baseUrl` origin check and the credential-free file download.
- **`getToken` validates its options when given a context**: like the other factories, `getToken(options, context)` now throws a `TypeError` for malformed `options`. Before, it skipped the check when a context was passed.
- **JSDoc**: the `getExtractStatus` reference links to its endpoint, and the `createNiceConnection` example runs as written.
