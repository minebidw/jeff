# Mocks

Shared test doubles for the TS suites:

- `tauri.ts` — `createMockInvoke` (records `install_app`-style command calls),
  `createFakeWallet` (configurable balance/receipts), `createFakeIpfs`
  (returns canned module bytes).

Nothing here talks to a real chain, gateway, or the Rust backend.
