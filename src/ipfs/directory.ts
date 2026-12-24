/**
 * UnixFS package discovery and file streaming on top of verified-fetch blocks.
 *
 * Discovery uses `ipfs-unixfs-exporter` against the verified-fetch blockstore
 * adapter. This handles nested and HAMT-sharded directories while keeping every
 * network byte behind verified-fetch's CID verification. Entry-link `Tsize`
 * values are never trusted for progress: files are classified and measured from
 * typed exporter nodes.
 */

import { exporter, type ReadableStorage } from "ipfs-unixfs-exporter";
import { isSafePackageEntryPath } from "../shared/appdir";
import {
  MAX_PACKAGE_ENTRIES,
  MAX_PACKAGE_TOTAL_BYTES,
  type PackageInventory,
} from "../shared/downloads";
import { parseVerifiedCid } from "./verifiedFetchBlockstore";
import {
  DirectoryWalkError,
  exactFileBytes,
  isFileLike,
  positiveLimit,
  visitDirectory,
  type DirectoryWalkErrorCode,
  type WalkState,
} from "./directoryWalk";

export { DirectoryWalkError };
export type { DirectoryWalkErrorCode };

/** Default maximum number of descendants inventoried below the root. */
export const DEFAULT_MAX_DIRECTORY_ENTRIES = MAX_PACKAGE_ENTRIES;

/** Default maximum number of path segments below the package root. */
export const DEFAULT_MAX_DIRECTORY_DEPTH = 16;

/** Default maximum exact decoded package size. */
export const DEFAULT_MAX_PACKAGE_TOTAL_BYTES = MAX_PACKAGE_TOTAL_BYTES;

/** Default number of file DAG blocks read concurrently while streaming. */
export const DEFAULT_FILE_BLOCK_CONCURRENCY = 2;

export interface PackageInventoryOptions {
  /** Signal that cancels pending block fetches and directory iteration. */
  signal?: AbortSignal;
  /** Maximum descendants below the package root; defaults to 10,000. */
  maxEntries?: number;
  /** Maximum `/`-separated path segments below the root; defaults to 16. */
  maxDepth?: number;
  /** Maximum exact decoded package size; defaults to 8 GiB. */
  maxTotalBytes?: number;
}

export interface PackageFileRangeOptions {
  /** Signal that cancels pending block fetches and content iteration. */
  signal?: AbortSignal;
  /** File byte offset to start reading; defaults to `0`. */
  offset?: number;
  /** Number of bytes to read from `offset`; omitted means read to EOF. */
  length?: number;
  /** Number of file DAG blocks fetched concurrently; defaults to 2. */
  blockReadConcurrency?: number;
}

/**
 * Build a strict, recursive inventory of a UnixFS package directory.
 *
 * # Arguments
 * - `rootCid`: Bare or `ipfs://` CID of the package root directory.
 * - `blockstore`: Verified-fetch-backed readable blockstore.
 * - `options`: Abort signal and package safety limits.
 *
 * # Returns
 * A deterministic depth-first inventory containing every descendant directory
 * and file, exact file sizes, and aggregate counts/totals.
 *
 * # Errors
 * - Throws `RangeError` when a limit is invalid.
 * - Throws `DirectoryWalkError` when the root is not a directory, a path is
 *   unsafe/conflicting, an entry is unsupported, a limit is exceeded, or a
 *   reported file size is invalid.
 * - Propagates verified-fetch/exporter errors for unavailable or unverifiable
 *   blocks.
 *
 * Postconditions:
 * - On success, the returned inventory passes `isPackageInventory`.
 * - All file `sizeBytes` values sum exactly to `totalBytes`.
 * - The root directory itself is not included in `entries`.
 */
export async function buildPackageInventory(
  rootCid: string,
  blockstore: ReadableStorage,
  options: PackageInventoryOptions = {},
): Promise<PackageInventory> {
  const { signal } = options;
  const maxEntries = positiveLimit(
    "maxEntries",
    options.maxEntries,
    DEFAULT_MAX_DIRECTORY_ENTRIES,
  );
  const maxDepth = positiveLimit(
    "maxDepth",
    options.maxDepth,
    DEFAULT_MAX_DIRECTORY_DEPTH,
  );
  const maxTotalBytes = positiveLimit(
    "maxTotalBytes",
    options.maxTotalBytes,
    DEFAULT_MAX_PACKAGE_TOTAL_BYTES,
  );
  const root = parseVerifiedCid(rootCid);
  const rootCidCanonical = root.toString();
  const entry = await exporter(root, blockstore, { signal });
  if (entry.type !== "directory") {
    throw new DirectoryWalkError(
      "root-must-be-directory",
      `package root ${rootCidCanonical} is not a UnixFS directory`,
    );
  }

  const state: WalkState = {
    entries: [],
    seenExact: new Set(),
    seenCaseInsensitive: new Set(),
    maxEntries,
    maxDepth,
    maxTotalBytes,
    entryCount: 0,
    totalBytes: 0,
    fileCount: 0,
    directoryCount: 0,
  };
  const ancestors = new Set<string>([rootCidCanonical]);
  await visitDirectory(entry, "", 0, { blockstore, signal, state, ancestors });

  const inventory: PackageInventory = {
    rootCid: rootCidCanonical,
    entries: state.entries,
    totalBytes: state.totalBytes,
    fileCount: state.fileCount,
    directoryCount: state.directoryCount,
  };
  return inventory;
}

/**
 * Stream a package file from an exact byte offset.
 *
 * # Arguments
 * - `rootCid`: Bare or `ipfs://` CID of the package root directory.
 * - `path`: Safe package-relative file path.
 * - `blockstore`: Verified-fetch-backed readable blockstore.
 * - `options`: Abort signal, byte range, and block-read concurrency.
 *
 * # Returns
 * An async iterable of ordered file byte chunks. Concatenated chunks starting
 * at the requested offset contain exactly `length` bytes (or the remainder of
 * the file when `length` is omitted).
 *
 * # Errors
 * - Throws `RangeError` when the range/concurrency is not a valid safe integer.
 * - Throws `DirectoryWalkError` for unsafe paths, non-files, unsupported
 *   UnixFS entries, or ranges outside the exact file size.
 * - Propagates verified-fetch/exporter errors for unavailable or unverifiable
 *   blocks.
 *
 * Postconditions:
 * - Concatenated output length never exceeds the exact UnixFS file size.
 * - No directory-link `Tsize` is used as the authoritative file length.
 */
export async function* streamPackageFile(
  rootCid: string,
  path: string,
  blockstore: ReadableStorage,
  options: PackageFileRangeOptions = {},
): AsyncGenerator<Uint8Array, void, unknown> {
  const { signal } = options;
  const blockReadConcurrency = positiveLimit(
    "blockReadConcurrency",
    options.blockReadConcurrency,
    DEFAULT_FILE_BLOCK_CONCURRENCY,
  );
  const offset = options.offset ?? 0;
  const length = options.length;
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new RangeError("offset must be a non-negative safe integer");
  }
  if (length !== undefined && (!Number.isSafeInteger(length) || length < 0)) {
    throw new RangeError("length must be a non-negative safe integer");
  }
  if (!isSafePackageEntryPath(path)) {
    throw new DirectoryWalkError(
      "unsafe-path",
      `package file path is unsafe: ${JSON.stringify(path)}`,
    );
  }

  const root = parseVerifiedCid(rootCid);
  let entry;
  try {
    entry = await exporter(`/ipfs/${root}/${path}`, blockstore, { signal });
  } catch (cause) {
    if ((cause as { name?: string } | null)?.name === "NotFoundError") {
      throw new DirectoryWalkError(
        "not-a-file",
        `package path ${JSON.stringify(path)} was not found under the package root`,
      );
    }
    throw cause;
  }
  if (!isFileLike(entry)) {
    throw new DirectoryWalkError(
      "not-a-file",
      `package path ${JSON.stringify(path)} is not a file`,
    );
  }
  if (entry.type === "file" && entry.unixfs.type === "symlink") {
    throw new DirectoryWalkError(
      "unsupported-entry",
      `package path ${JSON.stringify(path)} is a UnixFS symlink`,
    );
  }

  const fileSize = exactFileBytes(entry, path);
  if (offset > fileSize) {
    throw new DirectoryWalkError(
      "invalid-file-range",
      `offset ${offset} is beyond ${JSON.stringify(path)} size ${fileSize}`,
    );
  }
  if (length !== undefined && offset + length > fileSize) {
    throw new DirectoryWalkError(
      "invalid-file-range",
      `requested range exceeds ${JSON.stringify(path)} size ${fileSize}`,
    );
  }

  if (typeof (entry as unknown as { content?: unknown }).content === "function") {
    // File and raw nodes expose ranged content reading.
    const content = (entry as unknown as {
      content(options: {
        offset?: number;
        length?: number;
        signal?: AbortSignal;
        blockReadConcurrency?: number;
      }): AsyncGenerator<Uint8Array, void, unknown>;
    }).content({
      offset,
      length,
      signal,
      blockReadConcurrency,
    });
    // Some leaf types yield a single zero-length chunk for empty files;
    // the contract is that empty files produce no chunks at all.
    for await (const chunk of content) {
      if (chunk.byteLength > 0) yield chunk;
    }
    return;
  }
  // Identity leaves carry their bytes on the node itself; slice locally.
  const bytes = (entry as unknown as { bytes?: Uint8Array }).bytes;
  if (!(bytes instanceof Uint8Array)) {
    throw new DirectoryWalkError(
      "unsupported-entry",
      `package entry ${JSON.stringify(path)} exposes neither content nor bytes`,
    );
  }
  const end = length === undefined ? bytes.byteLength : offset + length;
  if (end > offset) yield bytes.subarray(offset, end);
}

