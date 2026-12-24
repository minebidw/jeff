/**
 * Validators and safety limits for downloaded UnixFS package data.
 *
 * These guards belong to the contracts declared in `./downloads.ts` and are
 * re-exported there so `downloads` stays the single import surface for the
 * contract. Values arriving from disk or Rust are untrusted: every guard
 * answers `false` for invalid data instead of throwing, so callers decide how
 * to reject it.
 */

import { CID } from "multiformats/cid";
import { isSafePackageEntryPath } from "./appdir";
import type {
  PackageChunkWriteResult,
  PackageDownloadFile,
  PackageDownloadSnapshot,
  PackageEntry,
  PackageInventory,
} from "./downloads";

/** Maximum decoded bytes transferred in one staging IPC chunk; mirrors Rust. */
export const MAX_CHUNK_BYTES = 4 * 1024 * 1024;

/** Hard safety cap on package-tree entries accepted by discovery/IPC. */
export const MAX_PACKAGE_ENTRIES = 10_000;

/** Hard safety cap on the exact decoded byte size of a package. */
export const MAX_PACKAGE_TOTAL_BYTES = 8 * 1024 ** 3;

/**
 * Check whether `value` is a finite, non-negative safe integer.
 *
 * @param value Candidate byte count or numeric limit.
 * @returns `true` iff the value can be used safely for byte accounting.
 */
function isSafeByteCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

/**
 * Check whether `value` is the canonical string form of a parseable CID.
 *
 * @param value Candidate bare CID string.
 * @returns `true` iff parsing succeeds and reparsing round-trips textually.
 */
export function isCanonicalCidString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    return CID.parse(value).toString() === value;
  } catch {
    return false;
  }
}

/**
 * Validate an untrusted package entry.
 *
 * @param value Value deserialized from disk/IPC or produced by a parser.
 * @returns `true` iff `value` has a safe path, canonical CID, valid kind, and
 *   an exact safe byte size when (and only when) it is a file.
 *
 * Postconditions:
 * - When `true`, the path passes `isSafePackageEntryPath`.
 */
export function isPackageEntry(value: unknown): value is PackageEntry {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<PackageEntry>;
  if (typeof candidate.path !== "string" || !isSafePackageEntryPath(candidate.path)) return false;
  if (!isCanonicalCidString(candidate.cid)) return false;
  if (candidate.kind === "directory") return candidate.sizeBytes === undefined;
  if (candidate.kind !== "file" || !isSafeByteCount(candidate.sizeBytes)) return false;
  return true;
}

/**
 * Validate an untrusted package inventory and all of its aggregate invariants.
 *
 * @param value Value deserialized from disk/IPC or produced by discovery.
 * @returns `true` iff every entry is valid, paths are unique case-sensitively
 *   and case-insensitively, counts agree with `entries`, and `totalBytes`
 *   equals the sum of file sizes within configured package limits.
 *
 * Postconditions:
 * - When `true`, all entry paths passed `isPackageEntry`; the inventory can be
 *   persisted and later consumed without re-deriving aggregate counts.
 */
export function isPackageInventory(value: unknown): value is PackageInventory {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<PackageInventory>;
  if (!Array.isArray(candidate.entries)) return false;
  if (candidate.entries.length > MAX_PACKAGE_ENTRIES) return false;
  if (candidate.rootCid === undefined || !isCanonicalCidString(candidate.rootCid)) return false;
  if (!isSafeByteCount(candidate.totalBytes)) return false;
  if (!isSafeByteCount(candidate.fileCount)) return false;
  if (!isSafeByteCount(candidate.directoryCount)) return false;
  if (candidate.fileCount + candidate.directoryCount !== candidate.entries.length) {
    return false;
  }

  const seenExact = new Set<string>();
  const seenCaseInsensitive = new Set<string>();
  let totalBytes = 0;
  let fileCount = 0;
  let directoryCount = 0;

  for (const entry of candidate.entries) {
    if (!isPackageEntry(entry)) return false;
    if (seenExact.has(entry.path) || seenCaseInsensitive.has(entry.path.toLowerCase())) {
      return false;
    }
    seenExact.add(entry.path);
    seenCaseInsensitive.add(entry.path.toLowerCase());

    if (entry.kind === "file") {
      fileCount += 1;
      totalBytes += entry.sizeBytes ?? 0;
    } else {
      directoryCount += 1;
    }
  }

  return (
    totalBytes === candidate.totalBytes &&
    fileCount === candidate.fileCount &&
    directoryCount === candidate.directoryCount &&
    totalBytes <= MAX_PACKAGE_TOTAL_BYTES
  );
}


/** App-id rule mirrored by Rust `validate_app_id`. */
function isSafeAppId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 64 &&
    /^[A-Za-z0-9_-]+$/.test(value) &&
    !value.startsWith(".")
  );
}

/**
 * Validate an untrusted staged-file progress record.
 *
 * @param value Raw value deserialized from Rust/disk.
 * @returns `true` iff the path/CIDs are valid and persisted size/status agree.
 */
export function isPackageDownloadFile(value: unknown): value is PackageDownloadFile {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<PackageDownloadFile>;
  if (typeof candidate.path !== "string" || !isSafePackageEntryPath(candidate.path)) return false;
  if (!isCanonicalCidString(candidate.cid)) return false;
  if (!isSafeByteCount(candidate.expectedBytes) || !isSafeByteCount(candidate.persistedBytes)) {
    return false;
  }
  if (candidate.persistedBytes > candidate.expectedBytes) return false;
  if (candidate.status === "pending") return candidate.persistedBytes === 0;
  if (candidate.status === "complete") return candidate.persistedBytes === candidate.expectedBytes;
  if (candidate.status === "partial") {
    return candidate.persistedBytes > 0 && candidate.persistedBytes < candidate.expectedBytes;
  }
  return false;
}

/**
 * Validate an untrusted package-download snapshot from Rust.
 *
 * @param value Raw value deserialized from Rust.
 * @returns `true` iff app/CID/inventory/aggregate/file records all agree and
 *   every inventory file has exactly one progress record.
 */
export function isPackageDownloadSnapshot(value: unknown): value is PackageDownloadSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<PackageDownloadSnapshot>;
  if (!isSafeAppId(candidate.appId)) return false;
  if (!isCanonicalCidString(candidate.packageCid)) return false;
  if (!isPackageInventory(candidate.inventory)) return false;
  if (candidate.inventory.rootCid !== candidate.packageCid) return false;
  if (!isSafeByteCount(candidate.totalBytes) || !isSafeByteCount(candidate.persistedBytes)) return false;
  if (!isSafeByteCount(candidate.fileCount) || !isSafeByteCount(candidate.completedFileCount)) return false;
  if (!Array.isArray(candidate.files) || candidate.files.length !== candidate.inventory.fileCount) {
    return false;
  }

  const filesByPath = new Map<string, PackageDownloadFile>();
  const filesByLowerPath = new Set<string>();
  for (const file of candidate.files) {
    if (!isPackageDownloadFile(file)) return false;
    if (filesByPath.has(file.path) || filesByLowerPath.has(file.path.toLowerCase())) return false;
    filesByPath.set(file.path, file);
    filesByLowerPath.add(file.path.toLowerCase());
  }

  let persistedBytes = 0;
  let completedFileCount = 0;
  for (const entry of candidate.inventory.entries) {
    if (entry.kind !== "file") continue;
    const file = filesByPath.get(entry.path);
    if (
      file === undefined ||
      file.cid !== entry.cid ||
      file.expectedBytes !== entry.sizeBytes
    ) {
      return false;
    }
    persistedBytes += file.persistedBytes;
    if (file.status === "complete") completedFileCount += 1;
  }

  return (
    candidate.totalBytes === candidate.inventory.totalBytes &&
    candidate.fileCount === candidate.inventory.fileCount &&
    candidate.persistedBytes === persistedBytes &&
    candidate.completedFileCount === completedFileCount
  );
}

/**
 * Validate an untrusted chunk-write acknowledgement.
 *
 * @param value Raw value deserialized from Rust.
 * @returns `true` iff the path is safe and the persisted length is non-negative.
 */
export function isPackageChunkWriteResult(value: unknown): value is PackageChunkWriteResult {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<PackageChunkWriteResult>;
  return (
    typeof candidate.path === "string" &&
    isSafePackageEntryPath(candidate.path) &&
    isSafeByteCount(candidate.persistedBytes)
  );
}
