---
paths:
  - "**/*.rs"
  - "**/Cargo.toml"
  - "**/Cargo.lock"
  - "**/build.rs"
  - "**/.cargo/**"
---

# Rust & Cargo Tooling on Windows

Apply these rules when building, testing, linting, or integrating Rust code on this Windows machine.

## Invoking Cargo and Rust tools

- **Native executables:** `cargo.exe`, `rustc.exe`, and `rustup.exe` are native binaries (not `.ps1` shims). Resolve paths explicitly when needed for `Start-Process`:

  ```powershell
  (Get-Command cargo.exe).Source
  ```

- **Clean log output:** Pass `--color=never` (or set `CARGO_TERM_COLOR=never`) when redirecting Cargo output to files so logs remain readable without ANSI escape sequences.
- **Long-running builds:** Initial dependency builds, procedural macros, release builds, and full workspace `cargo test` runs frequently exceed the shell observation window. Use the redirected-output and PID-polling workflow rather than waiting blindly on terminal output.

## Fast iteration and verification loop

- **Tight feedback during TDD:** Run targeted commands while iterating, then widen scope before finishing:
  1. `cargo test -p <crate> <test_filter>` (or `--lib` / `--test <integration_test>`) for the red-green cycle.
  2. `cargo check --workspace --all-targets` or `cargo clippy --workspace --all-targets` to catch compiler and lint issues across tests, examples, and benches.
  3. Full `cargo test --workspace` for final verification.
- **Inspecting test output:** Only pass `-- --nocapture` when debugging a specific failing test so output stays concise.
- **Debug assertions for contracts:** `cargo test` compiles in the debug profile by default, enabling `debug_assert!` / `debug_assert_eq!`. Use `debug_assert!` for internal contract preconditions and postconditions that may be omitted in `--release`, and use `Result` (or `assert!`) for untrusted inputs and mandatory runtime invariants.

## Windows-specific Rust pitfalls

- **File locking on executing binaries:** Windows locks `.exe`, `.dll`, and native `.node` libraries while loaded by any running process. Terminate lingering test servers, worker processes, or Node processes loading native addons before running `cargo build` or `cargo test`.
- **Path and newline portability:** Use `std::path::Path` / `PathBuf` rather than hardcoded `/` separators. Normalize line endings (`\r\n` vs `\n`) in golden/snapshot assertions so tests behave consistently across platforms.

## Rust and TypeScript interop hygiene

- **Keep Rust core independent of JS bindings:** Put domain logic in a pure Rust module or workspace crate that builds and passes `cargo test` natively without requiring a browser, Node.js, or WASM runtime. Keep `wasm-bindgen`, `napi-rs`, or FFI layers thin.
- **Rebuild bindings after Rust edits:** Modifying `.rs` files does not automatically update compiled WASM packages, `.node` native addons, or CLI binaries consumed by TypeScript. Run the project's binding/build step (e.g. `wasm-pack build`, `napi build`, or `cargo build`) before executing TypeScript tests that depend on Rust outputs.
- **Keep contract boundaries explicit:** Validate untrusted data crossing the JS/TS ↔ Rust boundary and map Rust errors into structured, documented exceptions/error values rather than panicking across FFI or WASM boundaries.
