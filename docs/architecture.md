# Architecture & security model

## Module map

```
┌──────────────────────────── Webview (TypeScript) ───────────────────────────┐
│   src/ui   │  src/blockchain  │   src/ipfs   │  src/lifecycle  │ src/shared │
└──────────────────────────────────────┬──────────────────────────────────────┘
                     Tauri IPC: commands ("ping", "install_app", ...)
                     and events ("app://lifecycle")
┌──────────────────────────────────────┴──────────────────────────────────────┐
│                        src-tauri (Rust — minimal)                           │
│    bridge/ → TypeScript      wasm/ → third-party apps      os/ → filesystem │
└──────────────────────────────────────┬──────────────────────────────────────┘
                     Wasmtime (no imports, fuel + memory caps)
┌──────────────────────────────────────┴──────────────────────────────────────┐
│                            third-party WASM apps                            │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Install flow

1. **Manifest** — fetched (IPFS/anywhere) and strictly validated by
   `src/lifecycle/manifest.ts`: safe id, SemVer, plausible CID, EVM payout
   address, integer wei price, optional sha256.
2. **Payment** — `src/blockchain` pays via an injected `WalletProvider` and
   accepts only receipts that pay the developer the exact price.
3. **Download** — `src/ipfs` fetches module bytes from a gateway.
4. **Integrity** — if the manifest carries `wasmSha256`, the bytes must match.
5. **Install** — base64 over IPC to `bridge::commands::install_app`, which
   re-validates the id, decodes, compile-checks with Wasmtime, and writes only
   `<app data>/apps/<id>.wasm` (path traversal impossible: `os::paths`).
6. **Run** — `start_app` spawns a fresh store per run: no host imports, no
   WASI, fuel budget, memory/table caps; only a `() -> ()` `_start` is called.

## Trust boundaries & invariants

| Boundary | Invariant | Enforced in |
|---|---|---|
| Internet → TS | manifests parse strictly; receipts verified; downloads hash-checked | `lifecycle`, `blockchain`, `ipfs` |
| TS → Rust (IPC) | ids re-validated; payloads decoded defensively; errors are strings | `bridge`, `shared/ipc.ts` |
| Rust → disk | app ids are slugs; all writes stay under `apps/` | `os/paths`, `os/fs` |
| Rust → untrusted code | zero capabilities; bounded fuel/memory; fixed `_start` signature | `wasm/engine`, `wasm/sandbox`, `wasm/runner` |

## Why Rust is small

Rust bugs can compromise the sandbox and the wallet, so Rust contains no UI,
no networking, and no business logic — only the three boundaries above. Every
Rust change should be review-heavy and covered by unit tests in the module
itself plus `tests/security/`.

## Known gaps (roadmap)

- **Payment settlement**: Rust trusts that TS verified the receipt. Production
  should independently confirm the on-chain transaction in `install_app`.
- **Cancellation**: `start_app` is synchronous; epoch-based preemption
  (`Config::epoch_interruption`) is needed to stop long-running modules.
- **On-chain price oracle** and multi-chain support in `src/blockchain`.
- **CSP hardening** in `src-tauri/tauri.conf.json` once the UI ships real
  content; restrictive `capabilities/` grants as plugins are added.
