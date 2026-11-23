# System / end-to-end tests

Full-desktop-app tests: real window, real Rust bridge, real Wasmtime sandbox.

Recommended tooling: [`tauri-driver`](https://tauri.app/develop/tests/webdriver/)
(WebdriverIO or Selenium as client). Run against a debug build:

```powershell
cargo install tauri-driver --locked
npm run tauri build -- --debug   # or `npm run tauri dev` for a live session
```

Smoke checklist to encode here as it grows:

1. Window opens and backend status shows `online` (ping works).
2. Installing the fixture manifest's module makes it appear in the app list.
3. Starting the module reports a completed run; stopping clears it.
4. Uninstalling removes the app from disk and the list.
5. A corrupted module (random bytes) is rejected at install time.
