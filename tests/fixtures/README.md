# Fixtures

Shared test data:

- `apps/hello-app.manifest.json` — a valid `AppManifest` (see
  `src/lifecycle/manifest.ts` for the schema). Replace `wasmCid` with a real
  module CID when adding download-dependent tests.
- `hashes.ts` — standard digests used by integrity tests.

Sample WASM binaries for system/security tests should also live here, e.g.
`modules/hello.wat` (text) compiled with `wat2wasm` or the `wat` crate.
