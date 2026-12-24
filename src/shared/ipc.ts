/**
 * Single source of truth for the TypeScript <-> Rust command surface.
 *
 * Rust implements these commands in `src-tauri/src/bridge/commands.rs`; the
 * names and payload shapes declared here must stay in sync with it. The real
 * `invoke` from `@tauri-apps/api` is loaded lazily so this module (and
 * everything built on top of it) stays testable outside a running webview.
 *
 * Every untrusted payload from Rust passes an `as*` validator from
 * `./ipcValidate.ts`; every caller-supplied argument passes an `assert*`
 * validator before serialization.
 */
import {
  asInstalledApp,
  asInstalledApps,
  asPackageChunkWriteResult,
  asPackageDownloadSnapshot,
  asPackageDownloadSnapshots,
  asString,
  assertCanonicalPackageCid,
  assertChunkWrite,
  assertSafeAppId,
  assertStagingInventory,
  assertWasmEntry,
  type InstalledApp,
} from "./ipcValidate";
import type { PackageChunkWriteResult, PackageDownloadSnapshot, PackageInventory } from "./downloads";

export type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

export const defaultInvoke: InvokeFn = async (cmd, args) => {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
};

export type { InstalledApp } from "./ipcValidate";

export const commands = {
  ping: (invokeFn: InvokeFn = defaultInvoke): Promise<string> =>
    invokeFn("ping").then(asString),

  installApp: (appId: string, wasmBase64: string, invokeFn: InvokeFn = defaultInvoke): Promise<InstalledApp> =>
    invokeFn("install_app", { appId, wasmBase64 }).then(asInstalledApp),

  listApps: (invokeFn: InvokeFn = defaultInvoke): Promise<InstalledApp[]> =>
    invokeFn("list_apps").then(asInstalledApps),

  /**
   * Compile and run an installed app in a fresh sandboxed container.
   *
   * @param appId Installed app id.
   * @param entry Optional app-folder-relative module path (`wasm/...`) for
   *   folder installs; omitted runs the recorded default entry point (folder
   *   installs) or the legacy single-module `<id>.wasm`.
   * @returns A human-readable run outcome (e.g. `"completed"`).
   * @throws {Error} If the id/entry are invalid, the app is not installed,
   *   the module lacks a `() -> ()` `_start`, or execution traps (including
   *   fuel exhaustion).
   */
  startApp: async (
    appId: string,
    entry?: string,
    invokeFn: InvokeFn = defaultInvoke,
  ): Promise<string> => {
    assertSafeAppId(appId);
    if (entry !== undefined) assertWasmEntry(entry);
    const args: Record<string, unknown> = entry === undefined ? { appId } : { appId, entry };
    return invokeFn("start_app", args).then(asString);
  },

  stopApp: (appId: string, invokeFn: InvokeFn = defaultInvoke): Promise<string> =>
    invokeFn("stop_app", { appId }).then(asString),

  uninstallApp: (appId: string, invokeFn: InvokeFn = defaultInvoke): Promise<string> =>
    invokeFn("uninstall_app", { appId }).then(asString),

  /**
   * Create staging folders and atomically persist a package journal.
   *
   * Idempotent: an existing, byte-identical journal preserves staged data; a
   * differing valid journal is rejected (`DownloadConflict`).
   *
   * @param appId Safe staging app id (also the install id).
   * @param packageCid Canonical package-root CID.
   * @param inventory Validated recursive package inventory (rootCid must
   *   equal `packageCid`).
   * @returns The disk-reconciled staging snapshot.
   * @throws {Error} If any identity is unsafe, the inventory violates its
   *   contract, an existing journal conflicts, or journal write/reconciliation
   *   fails.
   */
  beginPackageDownload: async (
    appId: string,
    packageCid: string,
    inventory: PackageInventory,
    invokeFn: InvokeFn = defaultInvoke,
  ): Promise<PackageDownloadSnapshot> => {
    assertStagingInventory(appId, packageCid, inventory);
    return invokeFn("begin_package_download", { appId, packageCid, inventory }).then(
      asPackageDownloadSnapshot,
    );
  },

  /**
   * Read and reconcile one staged package from disk.
   *
   * @returns The authoritative snapshot (fragment lengths, statuses).
   * @throws {Error} If the journal is missing/invalid or reconciliation fails.
   */
  readPackageDownload: (
    appId: string,
    packageCid: string,
    invokeFn: InvokeFn = defaultInvoke,
  ): Promise<PackageDownloadSnapshot> => {
    assertSafeAppId(appId);
    assertCanonicalPackageCid(packageCid);
    return invokeFn("read_package_download", { appId, packageCid }).then(asPackageDownloadSnapshot);
  },

  /** List and reconcile every readable staged download. */
  listPackageDownloads: (invokeFn: InvokeFn = defaultInvoke): Promise<PackageDownloadSnapshot[]> =>
    invokeFn("list_package_downloads").then(asPackageDownloadSnapshots),

  /**
   * Append one decoded chunk at an explicit offset of a staged file.
   *
   * Rust enforces offset == persisted length and rejects overruns; the
   * acknowledgement carries the authoritative `.part` length.
   *
   * @throws {Error} If Rust reports an offset/inventory/filesystem conflict.
   */
  appendPackageChunk: async (
    appId: string,
    packageCid: string,
    path: string,
    offset: number,
    chunkBase64: string,
    invokeFn: InvokeFn = defaultInvoke,
  ): Promise<PackageChunkWriteResult> => {
    assertChunkWrite(appId, packageCid, path, offset, chunkBase64);
    return invokeFn("append_package_chunk", {
      appId,
      packageCid,
      path,
      offset,
      chunkBase64,
    }).then(asPackageChunkWriteResult);
  },

  /**
   * Promote a fully written `.part` file to its final staged name.
   *
   * @returns The refreshed snapshot after promotion.
   * @throws {Error} On path/inventory validation or size-check failure.
   */
  completePackageFile: (
    appId: string,
    packageCid: string,
    path: string,
    invokeFn: InvokeFn = defaultInvoke,
  ): Promise<PackageDownloadSnapshot> => {
    assertSafeAppId(appId);
    assertCanonicalPackageCid(packageCid);
    return invokeFn("complete_package_file", { appId, packageCid, path }).then(
      asPackageDownloadSnapshot,
    );
  },

  /**
   * Delete one staged package, including journal and fragments.
   *
   * @returns The literal `"discarded"`.
   * @throws {Error} If identifiers are unsafe or removal fails.
   */
  discardPackageDownload: (
    appId: string,
    packageCid: string,
    invokeFn: InvokeFn = defaultInvoke,
  ): Promise<string> => {
    assertSafeAppId(appId);
    assertCanonicalPackageCid(packageCid);
    return invokeFn("discard_package_download", { appId, packageCid }).then(asString);
  },

  /**
   * Install a fully staged package into `<app data>/apps/<app-id>/`.
   *
   * Rust re-validates the journal, verifies every file is complete,
   * compile-checks every `wasm/*.wasm`, promotes the tree into the mandatory
   * folder layout, records the entry point, and removes the staging folder.
   * The staging download is kept when installation fails so it can be
   * retried without re-downloading.
   *
   * @param appId Slug the staging download belongs to (also the install id).
   * @param packageCid Canonical package-root CID of the staged download.
   * @returns The installed app record including its `entryPoint`.
   * @throws {Error} If arguments are unsafe, the staged download is
   *   incomplete or violates the app-folder layout, a wasm module fails to
   *   compile, or the filesystem operations fail.
   */
  installPackage: async (
    appId: string,
    packageCid: string,
    invokeFn: InvokeFn = defaultInvoke,
  ): Promise<InstalledApp> => {
    assertSafeAppId(appId);
    assertCanonicalPackageCid(packageCid);
    return invokeFn("install_package", { appId, packageCid }).then(asInstalledApp);
  },
};


