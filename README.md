# jeff — a crypto-paid, IPFS-delivered WASM app platform

A [Tauri 2](https://tauri.app) desktop application where users:

1. **pay** third-party developers in crypto (`src/blockchain`),
2. **download** the paid app's WASM module from IPFS (`src/ipfs`),
3. **run** it inside a sandboxed [Wasmtime](https://wasmtime.dev) container,
   with the whole flow orchestrated by `src/lifecycle` behind the UI (`src/ui`).

## Guiding rules

- **TypeScript carries the logic; Rust stays small.** Rust bugs are the most
  expensive bugs here (they guard the sandbox and the wallet), so the Rust core
  is reduced to three thin boundaries:

  | Rust module | Talks to | Contents |
  |---|---|---|
  | `src-tauri/src/bridge` | this app's TypeScript | Tauri commands + lifecycle events |
  | `src-tauri/src/wasm` | third-party WASM apps | Wasmtime engine, sandbox limits, module runner |
  | `src-tauri/src/os` | the operating system | filesystem layout, path-traversal defense |

- **Untrusted code has zero capabilities by default.** Third-party modules get
  no host imports and no WASI, run on a fuel budget (`sandbox::FUEL_PER_RUN`),
  and are capped by memory/table limits. A module's `_start` must be `() -> ()`.
- **The TypeScript <-> Rust contract lives in one place.** Command names and
  payload types are declared in `src/shared/ipc.ts` and implemented in
  `src-tauri/src/bridge/commands.rs`. Keep them in sync.

## Project layout

```
jeff/
├── index.html                  # Vite entry page
├── src/                        # TypeScript application
│   ├── main.tsx                # bootstrap
│   ├── ui/                     # UI module (React shell, components, app state)
│   ├── blockchain/             # crypto payment integration (wallet, receipts)
│   ├── ipfs/                   # IPFS content delivery (CID handling, gateway fetch)
│   ├── lifecycle/              # app lifecycle: manifests, install, run, uninstall
│   └── shared/                 # cross-module types, IPC contract, codecs
├── src-tauri/                  # Rust core (deliberately minimal, see above)
│   ├── src/
│   │   ├── main.rs             # thin binary entry point
│   │   ├── lib.rs              # Tauri builder, registers commands
│   │   ├── error.rs            # shared error type (serialized to TS as strings)
│   │   ├── bridge/             # TypeScript boundary
│   │   ├── wasm/               # third-party app boundary (Wasmtime)
│   │   └── os/                 # operating-system boundary
│   ├── capabilities/           # Tauri v2 capability grants
│   └── tests/                  # Rust integration tests (cargo test)
├── tests/                      # cross-cutting suites (see tests/README.md)
│   ├── unit/                   # vitest: one spec per TS module
│   ├── integration/            # vitest: multi-module flows with mocked IPC
│   ├── system/                 # end-to-end (tauri-driver/WebDriver)
│   ├── security/               # sandbox & payment security regressions
│   ├── performance/            # budgets & regression guards
│   ├── fixtures/               # manifests, hashes, sample modules
│   └── mocks/                  # fake invoke / wallet / IPFS
├── docs/                       # architecture & security model
└── public/                     # static assets served by Vite
```

## Getting started

Prerequisites: Node.js >= 18, npm, Rust stable, and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```powershell
npm install
npm run tauri dev      # run the desktop app in development
npm run build          # type-check + production frontend build
npm run tauri build    # bundle the desktop app
```

## Testing

| Kind | Location | Run |
|---|---|---|
| TS unit tests | `tests/unit/**` | `npm test` |
| TS integration tests | `tests/integration/**` | `npm test` |
| Rust unit tests | `#[cfg(test)]` in `src-tauri/src/**` | `cargo test` (from `src-tauri/`) |
| Rust integration tests | `src-tauri/tests/**` | `cargo test` (from `src-tauri/`) |
| System / E2E | `tests/system/**` | see its README |
| Security / performance | `tests/security/**`, `tests/performance/**` | see their READMEs |

## IDE setup

[VS Code](https://code.visualstudio.com/) +
[Tauri extension](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) +
[rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer).

