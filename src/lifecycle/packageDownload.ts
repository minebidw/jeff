/**
 * Crash-resumable package download orchestration.
 *
 * Drives the staged-download IPC contract (`src/shared/ipc.ts`, implemented
 * by Rust in `src-tauri/src/os/fs.rs`) from IPFS content discovered through
 * `buildPackageInventory`/`streamPackageFile`:
 *
 * 1. build a strict inventory of the package root CID,
 * 2. `begin` staging (idempotent; returns a disk-reconciled snapshot), then
 * 3. for every not-yet-complete file, stream only the missing byte range and
 *    append it in bounded chunks at exact offsets,
 * 4. promote each finished `.part` with `complete_package_file`.
 *
 * Any crash or cancellation leaves fragments on disk; running the same
 * download again resumes at the persisted byte offsets.
 */

import type { ReadableStorage } from "ipfs-unixfs-exporter";
import { buildPackageInventory, streamPackageFile } from "../ipfs/directory";
import { bytesToBase64 } from "../shared/bytes";
import { MAX_CHUNK_BYTES, type PackageDownloadSnapshot } from "../shared/downloads";
import { commands, defaultInvoke, type InvokeFn } from "../shared/ipc";

/** Thrown when the download is cancelled through its `AbortSignal`. */
export class PackageDownloadCancelledError extends Error {
  constructor() {
    super("package download was cancelled");
    this.name = "PackageDownloadCancelled";
  }
}

/**
 * Check whether `error` is a cancellation raised by `downloadPackage`.
 *
 * @param error Caught value.
 * @returns `true` iff `error` is a `PackageDownloadCancelledError`.
 */
export function isPackageDownloadCancelled(error: unknown): boolean {
  return error instanceof PackageDownloadCancelledError;
}

/** Injected collaborators for `downloadPackage`. */
export interface PackageDownloadDeps {
  /** Verified-fetch-backed blockstore the package CID resolves against. */
  blockstore: ReadableStorage;
  /** IPC override for tests; defaults to the real Tauri bridge. */
  invoke?: InvokeFn;
  /** Maximum decoded bytes per IPC chunk (1..=`MAX_CHUNK_BYTES`). */
  chunkSize?: number;
  /** Cancellation signal; aborts between chunks and inside block fetches. */
  signal?: AbortSignal;
  /** Progress reporter; receives authoritative and interpolated snapshots. */
  onProgress?: (snapshot: PackageDownloadSnapshot) => void;
}

/**
 * Throw when `signal` has been aborted.
 *
 * # Errors
 * - [`PackageDownloadCancelledError`] whenever `signal?.aborted` is true.
 */
function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new PackageDownloadCancelledError();
}

/**
 * Download (or resume) the package folder addressed by `packageCid` into the
 * staging area owned by `appId`.
 *
 * @param appId Safe staging app id (slug validated on both IPC sides).
 * @param packageCid Canonical package-root CID of a UnixFS directory.
 * @param deps Injected blockstore/IPC, chunk size, cancellation, progress.
 * @returns The final disk-reconciled snapshot: every file `complete`.
 * @throws {RangeError} If `chunkSize` is not an integer in `1..=MAX_CHUNK_BYTES`.
 * @throws {PackageDownloadCancelledError} When `signal` aborts the download.
 * @throws {DirectoryWalkError} When the CID is not a safe UnixFS directory or
 *   a file path/range is invalid (see `src/ipfs/directory.ts`).
 * @throws {Error} When Rust rejects any staging command, a chunk write is
 *   acknowledged with a length that does not match the written bytes, a file
 *   stream ends before the inventory size is reached, or the snapshot is
 *   missing a progress record for an inventory file.
 *
 * Postconditions:
 * - The returned snapshot passes `isPackageDownloadSnapshot` and reports
 *   `completedFileCount === fileCount` and `persistedBytes === totalBytes`.
 * - Every staged file's on-disk size equals the inventory size; content
 *   authenticity is guaranteed upstream by verified-fetch CID checks.
 * - Progress callbacks were invoked monotonically non-decreasing in
 *   `persistedBytes`, ending with the returned snapshot.
 */
export async function downloadPackage(
  appId: string,
  packageCid: string,
  deps: PackageDownloadDeps,
): Promise<PackageDownloadSnapshot> {
  const { blockstore, invoke = defaultInvoke, signal, onProgress = () => {} } = deps;
  const chunkSize = deps.chunkSize ?? MAX_CHUNK_BYTES;
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1 || chunkSize > MAX_CHUNK_BYTES) {
    throw new RangeError(`chunkSize must be an integer in 1..=${MAX_CHUNK_BYTES}`);
  }
  throwIfAborted(signal);

  const inventory = await buildPackageInventory(packageCid, blockstore, { signal });
  const rootCid = inventory.rootCid;
  let snapshot = await commands.beginPackageDownload(appId, rootCid, inventory, invoke);
  onProgress(snapshot);

  const recordByPath = new Map(snapshot.files.map((file) => [file.path, file]));


  for (const entry of inventory.entries) {
    if (entry.kind !== "file") continue;
    const record = recordByPath.get(entry.path);
    if (record === undefined) {
      throw new Error(`staging snapshot has no progress record for ${entry.path}`);
    }
    if (record.status === "complete") continue;

    const expected = entry.sizeBytes ?? 0;
    let offset = record.persistedBytes;

    /**
     * Advance the in-flight file's record and report an interpolated snapshot
     * (statuses stay validator-valid: complete files are only ever reported
     * by the authoritative `complete_package_file` snapshot).
     */
    const reportProgress = (): void => {
      const files = snapshot.files.map((file) =>
        file.path === entry.path && file.status !== "complete"
          ? {
              ...file,
              persistedBytes: offset,
              status: offset === 0 ? ("pending" as const) : ("partial" as const),
            }
          : file,
      );
      const persistedBytes = files.reduce((sum, file) => sum + file.persistedBytes, 0);
      snapshot = { ...snapshot, files, persistedBytes };
      onProgress(snapshot);
    };

    /** Write one exact chunk at the current offset and verify the acknowledgement. */
    const writeChunk = async (chunk: Uint8Array): Promise<void> => {
      throwIfAborted(signal);
      const result = await commands.appendPackageChunk(
        appId,
        rootCid,
        entry.path,
        offset,
        bytesToBase64(chunk),
        invoke,
      );
      if (result.persistedBytes !== offset + chunk.byteLength) {
        throw new Error(
          `staging backend acknowledged ${result.persistedBytes} persisted bytes for ` +
            `${entry.path}; expected ${offset + chunk.byteLength}`,
        );
      }
      offset = result.persistedBytes;
      if (offset < expected) reportProgress();
    };

    // Carry buffer: accumulate streamed pieces, emit exactly `chunkSize`
    // writes, and flush the tail after the stream ends.
    let carry: Uint8Array[] = [];
    let carryLength = 0;
    const takeChunk = (): Uint8Array | null => {
      if (carryLength < chunkSize) return null;
      const out = new Uint8Array(chunkSize);
      let filled = 0;
      while (filled < chunkSize) {
        const piece = carry[0];
        if (piece === undefined) throw new Error("chunk carry buffer underflow");
        const needed = chunkSize - filled;
        if (piece.byteLength <= needed) {
          out.set(piece, filled);
          filled += piece.byteLength;
          carry.shift();
        } else {
          out.set(piece.subarray(0, needed), filled);
          carry[0] = piece.subarray(needed);
          filled = chunkSize;
        }
      }
      carryLength -= chunkSize;
      return out;
    };
    const drainCarry = (): Uint8Array => {
      const out = new Uint8Array(carryLength);
      let written = 0;
      for (const piece of carry) {
        out.set(piece, written);
        written += piece.byteLength;
      }
      carry = [];
      carryLength = 0;
      return out;
    };

    const stream = streamPackageFile(rootCid, entry.path, blockstore, {
      signal,
      offset,
      length: expected - offset,
    });
    for await (const piece of stream) {
      throwIfAborted(signal);
      carry.push(piece);
      carryLength += piece.byteLength;
      for (let chunk = takeChunk(); chunk !== null; chunk = takeChunk()) {
        await writeChunk(chunk);
      }
    }
    throwIfAborted(signal);
    if (carryLength > 0) await writeChunk(drainCarry());
    if (offset !== expected) {
      throw new Error(`stream for ${entry.path} ended at ${offset} of ${expected} bytes`);
    }

    snapshot = await commands.completePackageFile(appId, rootCid, entry.path, invoke);
    onProgress(snapshot);
  }

  return snapshot;
}
