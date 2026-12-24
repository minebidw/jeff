---
paths:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "**/*.js"
  - "**/*.jsx"
  - "**/*.mjs"
  - "**/*.cjs"
  - "**/*.rs"
  - "**/package.json"
  - "**/Cargo.toml"
---

# Testing Architecture: Property-Based Testing & Runtime Independence

Apply these testing architecture guidelines across TypeScript/JavaScript and Rust projects.

## Property-based testing with configurable seeds

Prefer setting up a property-based testing (PBT) framework for algorithmic, parsing, serialization, state-machine, and contract-heavy code (especially invariants, round-trips, idempotence, and postconditions).

Every PBT setup should support **both fixed seeds** (deterministic reproduction and CI stability) and **randomly generated seeds** (broader input exploration):

- **Always make failures reproducible:** Whenever a random seed is used, ensure the seed is printed on failure (or logged at test start) so the exact failing case can be replayed with a fixed seed.
- **Promote found counterexamples:** When a random run discovers a real bug, preserve the minimal shrunk counterexample as a permanent deterministic regression test (or regression seed entry).

### TypeScript / JavaScript (`fast-check`)

- Use `fast-check` with `node:test`, Vitest, or Jest.
- Support a shared environment variable (e.g. `PBT_SEED`) to switch between fixed and random runs:

  ```typescript
  import fc from 'fast-check';

  const seed = process.env.PBT_SEED !== undefined
    ? Number(process.env.PBT_SEED)
    : Date.now() ^ Math.floor(Math.random() * 0x1_0000_0000);

  fc.assert(
    fc.property(fc.string(), (input) => {
      // assert invariant / postcondition
    }),
    { seed }
  );
  ```

- On failure, `fast-check` reports the `seed`, `path`, and shrunk counterexample; rerun with `PBT_SEED=<seed>` to reproduce deterministically.

### Rust (`proptest` or `quickcheck`)

- Prefer `proptest` for rich shrinking and automatic `proptest-regressions/` persistence (or `quickcheck` for lightweight needs).
- Note that `proptest` defaults to a deterministic RNG unless configured otherwise. To support both fixed and random seeds cleanly, construct a `TestRunner` (or test helper) that:
  - uses a fixed seed when `PBT_SEED` is set, or
  - generates a fresh random seed from OS entropy when `PBT_SEED` is unset and logs/includes that seed in panic output so any failure can be replayed with `PBT_SEED=<seed>`.
- Keep property tests fast in default runs and allow overriding iteration counts via environment variables (e.g. `PROPTEST_CASES` / `PBT_RUNS`).

## Node.js testability for browser-targeted JS/TS

- **Decouple non-UI logic from the browser:** JavaScript and TypeScript code intended to run in a web browser should still be importable and testable directly in **Node.js**—except for actual UI/DOM rendering code.
- **Avoid top-level browser globals in logic modules:** Do not reference `window`, `document`, `localStorage`, or browser-only globals directly inside parsers, domain models, state reducers, protocol handlers, or WASM/worker wrappers.
- **Inject platform dependencies:** Pass adapters (e.g. `fetch`, storage, clock, crypto, or binary loaders) as parameters or interfaces so tests run fast in Node.js (using `node:test`, Vitest, etc.) without launching a headless browser.
- **Scope UI tests separately:** Reserve DOM/browser test environments (`jsdom`, Playwright, etc.) for actual UI components and end-to-end browser integration.

## Testability in hybrid Rust + TypeScript projects

- **Test Rust core natively:** Keep core Rust logic testable via `cargo test` without requiring a JS engine or browser host.
- **Test JS/TS orchestration in Node.js:** Test TypeScript adapters, serialization glue, and cross-boundary contracts in Node.js against the built Rust artifact (WASM target compiled for Node/bundler, N-API addon, or CLI subprocess).
- **Test shared contracts on both sides:** When a data format or invariant spans Rust and TypeScript (e.g. JSON/binary schemas, error codes), verify round-trip and boundary behavior with shared fixtures or matching property tests.
