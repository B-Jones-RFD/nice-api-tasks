# Security Policy

This package sends NICE CXone (inContact) credentials and access tokens to the
NICE API on your behalf, so security reports are taken seriously.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.3.x   | Yes       |
| < 0.3   | No        |

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

Use GitHub's private vulnerability reporting:
<https://github.com/B-Jones-RFD/nice-api-tasks/security/advisories/new>.

Include what you found, how to reproduce it, and the version affected. You
should hear back within a week. If the report is confirmed, a fix will be
released as a patch and a GitHub Security Advisory published once it is
available.

## Scope notes

- Credentials and tokens are not stored. `getToken` takes the client ID,
  client secret, username and password on each call and returns the access
  token; every other task takes that token on each call. The package keeps no
  copy of either between calls.
- Credentials and tokens are sent only to `https://api-na1.niceincontact.com`,
  which is hard-coded. `getToken` posts the credentials as a form body to
  `/auth/token`; the other tasks send the token as an `Authorization: Bearer`
  header. The host cannot be changed by the caller.
- `getExtractData` downloads the finished extract from the file URL returned
  by the NICE API. That request is a plain `fetch` with no `Authorization`
  header and no credentials.
- The package does not check the file URL's origin, and it adds no header rules
  of its own: the requests carry only the headers each task sets.
- TLS certificate verification is Node's default. The package does not change
  it.
- The package logs nothing. When the NICE API returns an error, the rejection
  includes the HTTP status and the response body, so check what your own code
  logs from those errors.
