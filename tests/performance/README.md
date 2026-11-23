# Performance tests

Budgets to guard (add automated checks here as the app matures):

- Cold engine creation (`wasm::engine::build_engine`) < 250 ms.
- Install pipeline for a 10 MB module (download excluded) < 500 ms.
- `start_app` round-trip for the trivial fixture module < 100 ms.
- Fuel-metering overhead < 2x vs unmetered execution.
- UI stays responsive while a module runs (command thread never blocks the
  webview event loop).

Suggested approach: criterion benches in `src-tauri/benches/` for Rust-side
numbers; vitest + hi-res timers for the TS pipeline (already partially covered
by the integration suite).
