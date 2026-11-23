# Test layout

| Kind | Location | Runner | Notes |
|---|---|---|---|
| TypeScript unit tests | `tests/unit/**` | `npm test` (vitest) | pure logic of each module, no Tauri runtime |
| TypeScript integration tests | `tests/integration/**` | `npm test` (vitest) | several modules together, IPC mocked via `tests/mocks` |
| Rust unit tests | `#[cfg(test)]` modules in `src-tauri/src/**` | `cargo test` (from `src-tauri/`) | e.g. path-traversal defense, sandbox runner |
| Rust integration tests | `src-tauri/tests/**` | `cargo test` (from `src-tauri/`) | Rust-facing behavior without the UI |
| System / end-to-end tests | `tests/system/**` | see `tests/system/README.md` | full packaged app via WebDriver |
| Security tests | `tests/security/**` | mixed | sandbox limits, payment checks, path safety |
| Performance tests | `tests/performance/**` | mixed | budgets & regression guards |
| Fixtures | `tests/fixtures/**` | — | manifests, hashes, sample modules shared by suites |
| Mocks | `tests/mocks/**` | — | fake `invoke`, wallet, IPFS client |

Convention: anything runnable without the Tauri runtime goes through vitest;
anything needing the Rust side goes through cargo; anything needing the whole
desktop app goes through the system suite.
