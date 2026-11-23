# Rust integration tests

Per Cargo convention, every `*.rs` file in this folder becomes an integration
test binary compiled against the `jeff_lib` library crate. Run with:

```powershell
cargo test
```

These tests exercise Rust-facing behavior without the UI (commands, sandbox,
filesystem layout). Cross-language flows — TypeScript paying, downloading and
installing through the real IPC — belong in `tests/system/` at the repo root.
