# Security tests

This app executes untrusted code and moves money — treat this suite as the
regression gate for every security claim in `docs/architecture.md`.

Covered today (run with `cargo test` / `npm test`):

- App-id path traversal defense (`src-tauri/src/os/paths.rs` unit tests).
- Garbage/invalid WASM rejected before touching disk (`wasm/runner.rs`).
- Manifest validation (`tests/unit/lifecycle/manifest.spec.ts`).
- Payment receipt verification (`tests/unit/blockchain/payments.spec.ts`,
  `tests/integration/lifecycle-flow.spec.ts`).
- sha256 integrity of downloaded modules (`tests/unit/shared/hash.spec.ts`).

To add here as the sandbox matures:

- Fuel exhaustion: a `loop {}` module traps with `OutOfFuel` instead of hanging.
- Memory caps: a module growing beyond `sandbox::MAX_MEMORY_BYTES` traps.
- Zero host capabilities: no module can access WASI or host functions.
- Replayed/stale payment receipts are rejected (needs chain confirmation work).
- CSP hardening once the UI ships real content.
