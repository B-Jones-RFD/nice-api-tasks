---
'@b-jones-rfd/nice-api-tasks': patch
---

Fix: a call made with an already-aborted `signal` no longer sends a token request.

- **Aborted calls send nothing**: before, an action called with an aborted signal and no cached token still posted the credentials to `/auth/token` (to the connection's own host) before resolving `ABORTED`. It now resolves `ABORTED` without any request.
