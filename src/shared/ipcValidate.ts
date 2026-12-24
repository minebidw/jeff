/**
 * Validation helpers for the TypeScript <-> Rust IPC boundary.
 *
 * `./ipc.ts` is the command surface (the single place command names and
 * payload shapes are declared); this module holds the guards it uses:
 *
 * - `as*` functions validate untrusted payloads deserialized from Rust.
 * - `assert*` functions validate caller-supplied arguments before they are
 *   serialized to Rust.
 *
 * Payloads crossing the boundary are untrusted: violations are expected,
 * recoverable outcomes and therefore throw plain `Error`s (serialized to
 * strings across the bridge) — never `BugIndicatingError`.
 */

import { isSafePackageEntryPath } from "./appdir";
import { base64ToBytes } from "./bytes";
import {
  isCanonicalCidString,
  isPackageChunkWriteResult,
  isPackageDownloadSnapshot,
  isPackageInventory,
  MAX_CHUNK_BYTES,
  type PackageChunkWriteResult,
  type PackageDownloadSnapshot,
} from "./downloads";

/** An app installed on disk, as reported by Rust's `install_app`/`install_package`/`list_apps`. */
export interface InstalledApp {
  id: string;
  sizeBytes: number;
  /** Folder installs only: app-folder-relative entry module (`wasm/...`); absent for legacy installs. */
  entryPoint?: string;
  name?: string;
  version?: string;
}

/**
 * Validate an untrusted IPC payload as a string.
 *
 * @param value Raw value deserialized from Rust.
 * @returns The same string, narrowed.
 * @throws {Error} If `value` is not a string.
 */
export function asString(value: unknown): string {
  if (typeof value !== "string") throw new Error(`expected string from Rust, got ${typeof value}`);
  return value;
}

/**
 * Validate an untrusted IPC payload as an `InstalledApp`.
 *
 * @param value Raw value deserialized from Rust.
 * @returns The validated app; `entryPoint`/`name`/`version` are kept only
 *   when Rust sent them as strings.
 * @throws {Error} If `value` is not an object carrying a string `id` and a
 *   numeric `sizeBytes`.
 *
 * Postconditions:
 * - Optional keys exist on the result only if they were present and of type
 *   string in the payload.
 */
export function asInstalledApp(value: unknown): InstalledApp {
  if (typeof value !== "object" || value === null) throw new Error("expected object from Rust");
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || typeof v.sizeBytes !== "number") {
    throw new Error("malformed InstalledApp payload from Rust");
  }
  const app: InstalledApp = { id: v.id, sizeBytes: v.sizeBytes };
  if (typeof v.entryPoint === "string") app.entryPoint = v.entryPoint;
  if (typeof v.name === "string") app.name = v.name;
  if (typeof v.version === "string") app.version = v.version;
  return app;
}

/**
 * Validate an untrusted IPC payload as an array of `InstalledApp`s.
 *
 * @param value Raw value deserialized from Rust.
 * @returns One validated `InstalledApp` per element, in payload order.
 * @throws {Error} If `value` is not an array or any element is malformed
 *   (see `asInstalledApp`).
 */
export function asInstalledApps(value: unknown): InstalledApp[] {
  if (!Array.isArray(value)) throw new Error("expected array from Rust");
  return value.map(asInstalledApp);
}

/**
 * Validate an untrusted IPC payload as a staged-package snapshot.
 *
 * @param value Raw value deserialized from Rust.
 * @returns The same payload narrowed to `PackageDownloadSnapshot`.
 * @throws {Error} If Rust's payload violates the download snapshot contract.
 */
export function asPackageDownloadSnapshot(value: unknown): PackageDownloadSnapshot {
  if (!isPackageDownloadSnapshot(value)) {
    throw new Error("malformed package download snapshot from Rust");
  }
  return value;
}

/**
 * Validate an untrusted array of staged-package snapshots.
 *
 * @param value Raw value deserialized from Rust.
 * @returns One validated snapshot per element, in payload order.
 * @throws {Error} If the value is not an array or any snapshot is malformed.
 */
export function asPackageDownloadSnapshots(value: unknown): PackageDownloadSnapshot[] {
  if (!Array.isArray(value)) throw new Error("expected array from Rust");
  return value.map(asPackageDownloadSnapshot);
}

/**
 * Validate an untrusted chunk-write acknowledgement.
 *
 * @param value Raw value deserialized from Rust.
 * @returns The same payload narrowed to `PackageChunkWriteResult`.
 * @throws {Error} If Rust's payload violates the chunk-write contract.
 */
export function asPackageChunkWriteResult(value: unknown): PackageChunkWriteResult {
  if (!isPackageChunkWriteResult(value)) {
    throw new Error("malformed package chunk acknowledgement from Rust");
  }
  return value;
}

/**
 * Reject unsafe app ids before they are serialized to the Rust boundary.
 *
 * @param appId Caller-supplied id.
 * @throws {Error} If the id is not the slug accepted by `validate_app_id`.
 */
export function assertSafeAppId(appId: string): void {
  if (
    appId.length === 0 ||
    appId.length > 64 ||
    appId.startsWith(".") ||
    !/^[A-Za-z0-9_-]+$/.test(appId)
  ) {
    throw new Error(`invalid download app id: ${appId}`);
  }
}

/**
 * Reject non-canonical package CIDs before staging calls.
 *
 * @param packageCid Caller-supplied package CID.
 * @throws {Error} If multiformats cannot canonically round-trip the token.
 */
export function assertCanonicalPackageCid(packageCid: string): void {
  if (!isCanonicalCidString(packageCid)) {
    throw new Error(`invalid package CID: ${packageCid}`);
  }
}

/**
 * Validate an inventory against its staging identity before IPC.
 *
 * @param appId Caller-supplied app id.
 * @param packageCid Caller-supplied canonical package CID.
 * @param inventory Caller-supplied recursive inventory.
 * @throws {Error} If any identity is invalid, the root mismatches, or the
 *   inventory fails aggregate/path validation.
 */
export function assertStagingInventory(
  appId: string,
  packageCid: string,
  inventory: unknown,
): void {
  assertSafeAppId(appId);
  assertCanonicalPackageCid(packageCid);
  if (!isPackageInventory(inventory) || inventory.rootCid !== packageCid) {
    throw new Error("invalid package inventory for staging");
  }
}

/**
 * Validate a wasm entry point before it is serialized to the Rust boundary.
 *
 * @param entry Caller-supplied app-folder-relative entry path.
 * @throws {Error} If the path is not a safe package entry path, does not
 *   start with `wasm/`, or does not end with `.wasm`.
 */
export function assertWasmEntry(entry: string): void {
  if (!isSafePackageEntryPath(entry) || !entry.startsWith("wasm/") || !entry.endsWith(".wasm")) {
    throw new Error(`invalid wasm entry point: ${entry}`);
  }
}

/**
 * Validate a chunk-write request before IPC.
 *
 * @param appId Caller-supplied app id.
 * @param packageCid Caller-supplied canonical package CID.
 * @param path Inventory file path.
 * @param offset Persisted length to write at.
 * @param chunkBase64 Standard base64 chunk.
 * @throws {Error} If any identifier/path/offset/chunk contract is violated.
 */
export function assertChunkWrite(
  appId: string,
  packageCid: string,
  path: string,
  offset: number,
  chunkBase64: string,
): void {
  assertSafeAppId(appId);
  assertCanonicalPackageCid(packageCid);
  if (!isSafePackageEntryPath(path)) throw new Error(`invalid package path: ${path}`);
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("invalid chunk offset");
  const bytes = base64ToBytes(chunkBase64);
  if (bytes.length === 0) throw new Error("empty download chunk");
  if (bytes.length > MAX_CHUNK_BYTES) throw new Error("download chunk is too large");
}

