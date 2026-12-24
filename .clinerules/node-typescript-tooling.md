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
  - "**/package.json"
  - "**/tsconfig*.json"
---

# Node.js & TypeScript Tooling on Windows

Apply these rules when building, running, testing, or profiling JavaScript and TypeScript code on this machine (Node 24 on Windows with PowerShell).

## Invoking Node, npm, and local binaries

- **Avoid blocked `.ps1` shims:** PowerShell execution policy may block `npm.ps1`, `npx.ps1`, `pnpm.ps1`, or `yarn.ps1`. Prefer:
  - `npm.cmd` / `npx.cmd` (or `pnpm.cmd` / `yarn.cmd`)
  - Direct `node` entrypoints for local tools, e.g.:
    - `node node_modules/typescript/bin/tsc`
    - `node node_modules/eslint/bin/eslint.js`
- **Resolve executables explicitly** when passing `-FilePath` to `Start-Process`:

  ```powershell
  (Get-Command npm.cmd).Source
  (Get-Command node.exe).Source
  ```

- For `Start-Process`, always pass `npm.cmd` (never `npm.ps1`).

## Build freshness and TypeScript execution

- **Compiled output is not self-updating:** Running compiled files in `dist/` or `build/` directly does **not** trigger TypeScript compilation. After modifying any `.ts` source, rebuild (`tsc` or the project's build script) before running compiled code, benchmarks, workers, or smoke tests—unless using a script that explicitly builds first.
- **Type-checking vs runtime type-stripping:** Node 24 can execute erasable TypeScript syntax directly, but this does not perform type-checking. Always run `tsc --noEmit` (or the project's typecheck/build script) to verify types.
- **Cross-language artifacts:** In hybrid Rust + TypeScript projects, verify whether TypeScript imports generated Rust bindings (e.g., `wasm-pack`, `napi-rs`, or a built CLI binary) and rebuild those artifacts before running JS/TS integration tests.

## Subprocesses and local HTTP / IPC servers

- **Never block the event loop with `spawnSync`:** If a Node parent process owns an HTTP server, WebSocket server, or IPC server, do **not** use `spawnSync` or `execFileSync` to launch a client process that connects to it. Synchronous spawning blocks the parent event loop and prevents the server from accepting requests, causing deadlocks or false timeouts.
- **Use asynchronous `spawn`:** Spawn the child asynchronously, collect stdout/stderr streams, enforce an explicit timeout (killing the child if exceeded), await process close, and then assert.
- **Multi-process smoke helpers:** Prefer a visible `.mjs` or `.cjs` script for complex multi-process smoke tests, and ensure all child processes and servers are cleaned up in `finally` blocks so Windows does not keep file handles or ports open.

## V8 profiling and benchmarks

- **Isolate profiled from unprofiled runs:** Keep unprofiled benchmark timing runs strictly separate from `node --prof` runs. Never compare or substitute `--prof` timing measurements against an unprofiled baseline.
- **Account for V8 logfile naming:** Node prefixes `--logfile` names with the isolate address and PID:

  ```text
  isolate-<address>-<pid>-<requested-name>.log
  ```

- **Worker threads produce multiple logs:** List generated isolate logs explicitly, process each with `node --prof-process`, and identify main/control isolates versus worker isolates before interpreting hotspots.
- **Expect long runtimes:** Both profiling and `--prof-process` can exceed the shell observation window; redirect reports to an ignored artifact directory and poll the process PID.
