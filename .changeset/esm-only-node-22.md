---
'@b-jones-rfd/nice-api-tasks': minor
---

ESM only, on Node 22.12 or later.

- **ESM only**: the package now ships a single ES module build with an `exports` map. CommonJS projects on Node 22.12 or later can still `require()` it.
- **Node 22.12**: `engines.node` is now `>=22.12.0`.
- **Provenance**: releases are published from GitHub Actions with npm provenance.

**Breaking changes**

- The CommonJS build (`dist/index.js` as CJS) and the `module` field (`dist/index.mjs`) are gone. Import the package by name; `require('@b-jones-rfd/nice-api-tasks')` works on Node 22.12 or later.
- Node 18 and 20 are no longer supported. Upgrade to Node 22.12 or later.
