# @b-jones-rfd/nice-api-tasks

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
