# Security Policy

This package sends NICE CXone (inContact) credentials and access tokens to the
NICE API on your behalf, so security reports are taken seriously.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.4.x   | Yes       |
| < 0.4   | No        |

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

Use GitHub's private vulnerability reporting:
<https://github.com/B-Jones-RFD/nice-api-tasks/security/advisories/new>.

Include what you found, how to reproduce it, and the version affected. You
should hear back within a week. If the report is confirmed, a fix will be
released as a patch and a GitHub Security Advisory published once it is
available.

## Scope notes

- **Where credentials are held.** The client ID, client secret, username and
  password are held in memory by the connection (or by a context from
  `createConnectionContext`) for its lifetime. The access token is cached in
  the same context until shortly before it expires, or until a 401. If NICE
  sends no usable `expires_in`, the token is kept until a 401.
- **Which host receives them.** Credentials and the token go only to the
  `baseUrl` origin the connection was created with. `baseUrl` must be https,
  with no user info and no path. Every request is resolved against it and
  refused if it lands on another origin. A `jobId` is URI-encoded before it
  goes into a path.
- **The extract download.** `getExtractData` downloads the extract from the
  file URL NICE returns, which can be on another host (a presigned storage
  link). This is a deliberate exception to the rule above. That request must be
  https with no user info, carries no `Authorization` header and no credentials
  (`credentials: 'omit'`), and relies on the URL's own signature. The package
  never puts the URL in an error message.
- **Headers.** Callers cannot pass headers. The package sets `Authorization`
  and `Content-Type` itself.
- **TLS.** Certificate verification is Node's default and is never turned off.
- **Logging.** The package logs nothing. Actions resolve to a `Failure` rather
  than throwing. A `Failure`'s `error` and `details` carry the response body
  of the server that answered (NICE, or the storage host for a download),
  never credentials, tokens or request bodies. Check what your own code logs.
- **Cancellation.** A call made with an already-aborted `signal` sends
  nothing, not even the token request (fixed in 0.4.1).
