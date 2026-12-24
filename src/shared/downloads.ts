/**
 * Contracts for a downloaded UnixFS package inventory and its entries.
 *
 * These types cross the TypeScript boundary consumed by the download journal
 * and, later, by Tauri IPC. Values arriving from disk or Rust are untrusted
 * and must pass the validators before use; the guard functions and safety
 * limits live in `./downloadsValidate.ts` and are re-exported here so
 * `downloads` stays the single import surface for the contract.
 */

export {
  MAX_CHUNK_BYTES,
  MAX_PACKAGE_ENTRIES,
  MAX_PACKAGE_TOTAL_BYTES,
  isCanonicalCidString,
  isPackageChunkWriteResult,
  isPackageDownloadFile,
  isPackageDownloadSnapshot,
  isPackageEntry,
  isPackageInventory,
} from "./downloadsValidate";

/** One entry in a UnixFS package tree. */
export type PackageEntryKind = "file" | "directory";

/** One descendant of the package root directory. */
export interface PackageEntry {
  /** Safe, canonical, `/`-separated path relative to the package root. */
  path: string;
  /** UnixFS node classification; raw/identity leaves are files. */
  kind: PackageEntryKind;
  /** Canonical bare CID string of the UnixFS node. */
  cid: string;
  /** Exact decoded size for files; omitted for directories. */
  sizeBytes?: number;
}

/** A validated recursive inventory of the package root directory. */
export interface PackageInventory {
  /** Canonical bare CID string of the package root directory. */
  rootCid: string;
  /** Deterministic depth-first list of all descendants (the root is absent). */
  entries: PackageEntry[];
  /** Sum of exact `sizeBytes` over all file entries. */
  totalBytes: number;
  /** Number of entries whose `kind` is `"file"`. */
  fileCount: number;
  /** Number of entries whose `kind` is `"directory"`. */
  directoryCount: number;
}

/** Status of one staged file, as reconciled by Rust from disk. */
export type PackageFileStatus = "pending" | "partial" | "complete";

/** Disk-backed progress for one file in a staged package. */
export interface PackageDownloadFile {
  /** Exact inventory path. */
  path: string;
  /** Canonical CID of the inventory file. */
  cid: string;
  /** Exact expected decoded size. */
  expectedBytes: number;
  /** Authoritative persisted length (`<= expectedBytes`). */
  persistedBytes: number;
  /** Derived disk state. */
  status: PackageFileStatus;
}

/** A complete view of a staged package after disk reconciliation. */
export interface PackageDownloadSnapshot {
  /** Safe app-id slug owning the staging folder. */
  appId: string;
  /** Canonical package-root CID token. */
  packageCid: string;
  /** Immutable validated inventory persisted in the staging journal. */
  inventory: PackageInventory;
  /** Exact inventory package size. */
  totalBytes: number;
  /** Sum of persisted bytes over files. */
  persistedBytes: number;
  /** Number of inventory files. */
  fileCount: number;
  /** Number of files whose status is `"complete"`. */
  completedFileCount: number;
  /** One progress record for every inventory file. */
  files: PackageDownloadFile[];
}

/** Result of one accepted offset chunk write. */
export interface PackageChunkWriteResult {
  /** Exact inventory path written. */
  path: string;
  /** Authoritative `.part` length after the durable write. */
  persistedBytes: number;
}
