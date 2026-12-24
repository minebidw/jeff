# Architecture & security model

## Module map

```
в”Њв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ Webview (TypeScript) в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”ђ
в”‚   src/ui   в”‚  src/blockchain  в”‚   src/ipfs   в”‚  src/lifecycle  в”‚ src/shared в”‚
в””в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”¬в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”
                     Tauri IPC: commands ("ping", "install_app", ...)
                     and events ("app://lifecycle")
в”Њв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”ґв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”ђ
в”‚                        src-tauri (Rust вЂ” minimal)                           в”‚
в”‚    bridge/ в†’ TypeScript      wasm/ в†’ third-party apps      os/ в†’ filesystem в”‚
в””в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”¬в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”
                     Wasmtime (no imports, fuel + memory caps)
в”Њв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”ґв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”ђ
в”‚                            third-party WASM apps                            в”‚
в””в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”

## App identity & licenses (ERC-721)

Apps are identified by ERC-721 NFTs: owning the NFT is owning the app's
license (license ID). The NFT's contract вЂ” the **license registry** вЂ” is the
on-chain source of truth linking licenses to installable content:

- A registry **without** type IDs (`"single-manifest"`) MUST provide a single
  manifest CID that applies to every NFT it manages.
- A registry **with** a list of valid type IDs (`"typed"`) MUST associate
  every valid type ID with a manifest CID and MUST provide that association;
  every NFT it manages MUST be associated with a type ID, and it MUST provide
  a way to check the type ID of any caller-specified NFT. The valid-type-ID
  list is **append-only**: the contract MUST NOT allow removal of valid type
  IDs (removal would break existing NFTs).

TypeScript contract surface: `src/blockchain/license.ts` вЂ” `LicenseRef`
(contract address + token id), `LicenseRegistryInfo`/`LicenseRegistryKind`,
the `LicenseContractReader` interface, and the reference
`ERC721_APP_REGISTRY_ABI`. Concrete readers are built on `viem`; on-chain
uint256 ids travel as canonical decimal strings so no precision is lost.
Untrusted registry data is validated with `isLicenseRegistryInfo`. Installing
an app gates on owning its license NFT (`isLicenseOwnedBy`); purchase is
conducted in a separate flow.

## Manifest specification

A manifest is a short JSON file that contains or links to everything related
to the app it describes:

- **MUST** contain `packageCid` вЂ” the CID of the folder downloaded to install
  the app.
- **MAY** contain `version` вЂ” contains app version in "MAJOR.MINOR.PATCH" format
- **MAY** contain the user-visible app `name` (optionally refined by
  `shortName`/`fullName`), a `description`, and `capsules` вЂ” CIDs of capsule
  images.
- Payment terms are **not** part of the manifest: recipient and amount come
  from the payment/license layer (`src/blockchain/payments.ts`). The legacy
  `AppManifest` carried `paymentAddress`/`priceWei`; that flow is deprecated.

**Capsule images** advertise the app: thumbnails, banner art, cover art, hero
images, screenshots, etc., in various resolutions and aspect ratios (refer to
Steam / mobile store / social media / physical media conventions when picking dimensions).

Type: `AppPackageManifest` (+ `CapsuleImage`) in `src/shared/types.ts`. The
strict parser is `parseAppPackageManifest` in `src/lifecycle/manifest.ts`
(canonical CID validation, safe slug id, SemVer, capsule bounds). The legacy
single-module `AppManifest` and `parseAppManifest` are **deprecated** but
still working until the folder-based flow replaces them.

## App installation structure

An app is no longer a single WASM file. Each app installs into its own newly
created folder, and app code must not be able to traverse out of it:

```
<app data>/apps/<app-id>/     # the app folder (path-traversal proof id)
в”њв”Ђв”Ђ wasm/                     # ALL WASM files allowed to run in the sandbox
в”њв”Ђв”Ђ shaders/                  # ALL shaders allowed to compile/execute on the host GPU
в”њв”Ђв”Ђ assets/                   # immutable assets, read via standard WASI
в””в”Ђв”Ђ usr/                      # mutable state via WASI вЂ” the ONLY app-writable dir
```

- **wasm** вЂ” every module the sandbox may run (each one still compiled inside
  a zero-capability, fuel- and memory-bounded container).
- **shaders** вЂ” every shader that may be compiled and executed on the host's
  GPU. Shaders are written in or compiled from WebGL/WebGPU forms; shader
  compilation must be executable on any platform.
- **assets** вЂ” immutable files the app reads through standard WASI.
- **usr** вЂ” files the app reads and writes through standard WASI; the only
  directory whose contents the app may change.

Safety pieces in place: entry paths are validated identically on both sides
(`src/shared/appdir.ts` в†” `src-tauri/src/os/paths.rs::validate_entry_rel_path`),
app ids remain slug-validated, and `os::fs::create_app_structure` creates the
folder layout idempotently. The folder-based install is implemented:
`os::install::install_package_from_download` promotes a fully staged download
into this layout, compile-checks every `wasm/*.wasm` before replacing the
previous install, records `{ packageCid, entryPoint, totalBytes }` in
`<apps>/<id>/app.json` (the entry point is the lexicographically smallest
`wasm/*.wasm`), and discards the staging download on success. WASI preopen
scoping is still planned (roadmap).

**Package names & the package-root VFS** (groundwork in place): a package
name вЂ” dot-separated lowercase alphanumeric segments (`app.com.jeff`, в‰¤64
bytes) вЂ” names the package folder, which is the root of the app's virtual
file system; IPFS stores an image of that tree like any other folder.
`src/shared/pkgpath.ts` and `src-tauri/src/os/pkgpath.rs` (mirrored) provide
`isValidPackageName`/`validate_package_name` and
`resolvePackagePath`/`resolve_package_path`: leading `/` resolves against the
package root, otherwise against the current folder (WASI); `.`/`..` are
parsed, empty segments dropped, and any path escaping the package root after
parsing is rejected. Resolved segments must satisfy the same host-safety
rules as installed package entries.

## Install flow (legacy single-module вЂ” deprecated)

**Deprecated:** non-folder installs. Kept working until the folder-based flow
lands; do not build on it (see the target flow below).

1. **Manifest** вЂ” fetched (IPFS/anywhere) and strictly validated by
   `src/lifecycle/manifest.ts`: safe id, SemVer, plausible CID, EVM payout
   address, integer wei price, optional sha256.
2. **Payment** вЂ” `src/blockchain` pays via an injected `WalletProvider` and
   accepts only receipts that pay the developer the exact price.
3. **Download** вЂ” `src/ipfs` fetches module bytes from a gateway.
4. **Integrity** вЂ” if the manifest carries `wasmSha256`, the bytes must match.
5. **Install** вЂ” base64 over IPC to `bridge::commands::install_app`, which
   re-validates the id, decodes, compile-checks with Wasmtime, and writes only
   `<app data>/apps/<id>.wasm` (path traversal impossible: `os::paths`).
6. **Run** вЂ” `start_app` spawns a fresh store per run: no host imports, no
   WASI, fuel budget, memory/table caps; only a `() -> ()` `_start` is called.

## Target flow: discovery в†’ license в†’ install в†’ run (folder-based)

The folder-based flow supersedes the deprecated single-module flow. Purchase
is conducted separately; this flow only ever *verifies* licenses.

1. **Connect** вЂ” log into a blockchain through an injected `WalletProvider`
   (identity + signing). Locate the app's ERC-721 license registry: the
   contract address may be obtained from anywhere вЂ” planned: external
   user-provided sources and an in-app cache. Addresses are untrusted input:
   validate the shape (`isValidAddress`), confirm the on-chain registry
   surface (`describeRegistry` в†’ `isLicenseRegistryInfo`) before any use.
2. **Resolve manifests** вЂ” read the registry's manifest association
   (`describeRegistry`): the single manifest CID, or the per-type manifest
   CIDs of the append-only valid-type-ID list (`typeIdOf` maps each license
   NFT to its type). Download the manifest JSON from IPFS and strictly
   validate it (`parseAppPackageManifest`).
3. **Build listings** вЂ” download the capsule images referenced by each
   manifest and build app listings (name variants, description, capsules)
   for the UI store grid. Browsing requires no license.
4. **Verify license** вЂ” when the user picks an app, verify they own an NFT
   license from that registry (`isLicenseOwnedBy` via the injected
   `LicenseContractReader`; the install orchestrator
   `installPackageApp` gates on it when a license context is provided).
   Purchase happens in a separate flow; this step is an ownership check only.
5. **Install** вЂ” `downloadPackage` builds the package inventory
   (`buildPackageInventory`), stages it crash-resumably
   (`begin_package_download` + offset-checked `append_package_chunk` +
   `complete_package_file`), and `install_package` promotes the staged tree
   into `<apps>/<id>/{wasm,shaders,assets,usr}`: Rust re-validates the id
   and every entry path, verifies completeness, compile-checks every
   `wasm/*.wasm`, records the entry point in `app.json`, and discards the
   staging folder. Failures keep the staging download for a resumable retry.
6. **Run** вЂ” `start_app` runs an installed app's entry module in a fresh
   sandbox: an explicit `entry` (`wasm/...`) or the recorded default for
   folder installs, `<id>.wasm` for legacy installs. WASI preopens confined
   to the app folder (`assets`/`shaders` read-only, `usr` writable) are
   planned (needs `wasmtime-wasi`).

## Trust boundaries & invariants

| Boundary | Invariant | Enforced in |
|---|---|---|
| Internet в†’ TS | manifests parse strictly; receipts verified; downloads hash-checked; registry data validated | `lifecycle`, `blockchain`, `ipfs` |
| Chain в†’ TS | registry kinds and ids validated before use (`isLicenseRegistryInfo`, `isValidTypeId`) | `blockchain/license.ts` |
| Sources в†’ TS | registry addresses from arbitrary sources (user input, cache) are shape-validated and their registry surface confirmed before any call | `blockchain/license.ts` (address sources: UI/cache, planned) |
| IPFS в†’ UI | capsule images are untrusted media fetched by CID вЂ” rendered, never executed | `ipfs`, `ui` (planned) |
| TS в†’ Rust (IPC) | ids + package entry paths re-validated; payloads decoded defensively; errors are strings | `bridge`, `shared/ipc.ts`, `shared/appdir.ts` |
| Rust в†’ disk | app ids are slugs; every write stays under `apps/<id>/`; entries validated | `os/paths`, `os/fs` |
| Rust в†’ untrusted code | zero capabilities; bounded fuel/memory; fixed `_start` signature | `wasm/engine`, `wasm/sandbox`, `wasm/runner` |
| App в†’ host GPU | only `shaders/` content may compile; WebGL/WebGPU forms; platform-agnostic compilation | `wasm` (planned) |
| App в†’ app folder | WASI preopens scoped to the app folder; only `usr/` writable | `wasm/runner`, `os/fs` (planned) |

## Why Rust is small

Rust bugs can compromise the sandbox and the wallet, so Rust contains no UI,
no networking, and no business logic вЂ” only the three boundaries above. Every
Rust change should be review-heavy and covered by unit tests in the module
itself plus `tests/security/`.

## Known gaps (roadmap)

- **Blockchain login & contract sources**: wallet-based login (identity via
  `WalletProvider`), app-registry address resolution from arbitrary sources вЂ”
  external user-provided sources and an in-app cache вЂ” validated before use.
- **App discovery & listings UI**: read manifest associations from the
  registry, download + validate manifests, fetch capsule images, and build
  app listings for the UI store grid (the parsing/download/install pieces
  exist; the store-grid UI and registry-address sources do not).
- **License registry reader**: `LicenseContractReader` implementation on
  `viem` (kind detection, per-type manifest CIDs, `typeIdOf`, license
  ownership via `isLicenseOwnedBy`). Purchase is conducted separately from
  this flow; the install gate is ownership verification only.
- **WASI preopens**: mount `wasm/`, `shaders/`, `assets/`, `usr/` scoped to
  the app folder (`wasmtime-wasi`); only `usr/` opened writable.
- **Shader pipeline**: validate and cross-platform compile `shaders/`
  content (WebGL/WebGPU forms) via `wgpu` before an app may use it.
- **Cancellation**: `start_app` is synchronous; epoch-based preemption
  (`Config::epoch_interruption`) is needed to stop long-running modules.
- **Purchase flow** (separate from install): on-chain price oracle,
  settlement verification, and multi-chain support in `src/blockchain`.
- **CSP hardening** in `src-tauri/tauri.conf.json` once the UI ships real
  content; restrictive `capabilities/` grants as plugins are added.
