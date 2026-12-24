/**
 * Depth-first walk over a UnixFS directory DAG with strict safety checks.
 *
 * Used by `directory.ts` to build package inventories: nested and HAMT-sharded
 * directories are traversed through the exporter, every child is classified
 * from its typed node (link `Tsize` values are never trusted), and unsafe
 * paths, conflicting/cyclic links, and limit violations abort the walk with a
 * typed `DirectoryWalkError`.
 */

import { exporter, type ReadableStorage } from "ipfs-unixfs-exporter";
import { isSafePackageEntryPath } from "../shared/appdir";

/** Why a directory walk was rejected; surfaced verbatim to callers. */
export type DirectoryWalkErrorCode =
  | "unsafe-path"
  | "unsupported-entry"
  | "conflicting-path"
  | "too-many-entries"
  | "too-deep"
  | "total-size-exceeded"
  | "invalid-file-size"
  | "not-a-file"
  | "invalid-file-range"
  | "root-must-be-directory"
  | "cyclic-link";

/** Typed walk failure: `code` is stable and meant for `expect(error).toBe...`-style assertions. */
export class DirectoryWalkError extends Error {
  readonly code: DirectoryWalkErrorCode;

  constructor(code: DirectoryWalkErrorCode, message: string) {
    super(message);
    this.name = "DirectoryWalkError";
    this.code = code;
  }
}

/** Mutable walk state threaded through `visitDirectory` recursion. */
export interface WalkState {
  /** Completed entries in deterministic depth-first order. */
  entries: Array<{ path: string; kind: "file" | "directory"; cid: string; sizeBytes?: number }>;
  /** Exact entry paths already emitted. */
  seenExact: Set<string>;
  /** Lower-cased entry paths already emitted (Windows-host collision guard). */
  seenCaseInsensitive: Set<string>;
  /** Hard caps configured for this walk. */
  maxEntries: number;
  maxDepth: number;
  maxTotalBytes: number;
  /** Running counters. */
  entryCount: number;
  totalBytes: number;
  fileCount: number;
  directoryCount: number;
}

/**
 * Validate a positive integer limit, falling back to `fallback` when absent.
 *
 * @param name Limit name (used in the error message).
 * @param value Caller-supplied value; `undefined` selects `fallback`.
 * @param fallback Default used when `value` is `undefined`.
 * @returns The validated limit.
 * @throws {RangeError} When `value` is present but not a positive safe integer.
 */
export function positiveLimit(name: string, value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive safe integer`);
  }
  return value;
}

/**
 * Check whether an exporter node is file-like (real file, raw block, or
 * identity CID leaf).
 *
 * @param entry Exporter node being classified.
 * @returns `true` for nodes whose content is the file's bytes.
 */
export function isFileLike(
  entry: { type: string },
): boolean {
  return entry.type === "file" || entry.type === "raw" || entry.type === "identity";
}

/**
 * Extract the exact decoded size of a file-like node.
 *
 * Directory-link `Tsize` values are never trusted; the size comes from the
 * typed node itself (`unixfs.fileSize` for files, byte length for raw and
 * identity leaves).
 *
 * @param entry File-like exporter node.
 * @param path Walk path of the node (error messages only).
 * @returns The exact size as a safe integer.
 * @throws {DirectoryWalkError} With code `invalid-file-size` when the node
 *   does not report a usable non-negative safe-integer size.
 */
export function exactFileBytes(
  entry: {
    type: string;
    unixfs?: { fileSize?: unknown };
    size?: unknown;
    bytes?: unknown;
  },
  path: string,
): number {
  let size: unknown;
  const fileSize = entry.unixfs?.fileSize;
  if (typeof fileSize === "function") {
    // v16 exporter: unixfs.fileSize() is a getter method returning BigInt.
    size = fileSize.call(entry.unixfs);
  } else if (fileSize !== undefined) {
    size = fileSize;
  } else if (entry.bytes instanceof Uint8Array) {
    // Identity leaves carry their bytes directly.
    size = entry.bytes.byteLength;
  } else {
    size = entry.size; // raw leaves report their byte length as BigInt.
  }
  if (typeof size === "bigint") {
    if (size < 0n || size > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new DirectoryWalkError("invalid-file-size", `file ${path} reports an unusable size ${size}`);
    }
    return Number(size);
  }
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) {
    throw new DirectoryWalkError(
      "invalid-file-size",
      `file ${path} does not report a usable size (${String(size)})`,
    );
  }
  return size;
}


/** Visitor options carried through the recursive walk (subset of exporter options). */
interface VisitContext {
  blockstore: ReadableStorage;
  signal: AbortSignal | undefined;
  state: WalkState;
  /** CIDs of directories on the current path — detects cyclic links. */
  ancestors: Set<string>;
}

/**
 * Visit one directory node and recurse into its children.
 *
 * @param entry Exported directory node (root or nested).
 * @param path Walk path of the directory (`""` for the root).
 * @param depth Depth below the package root (root = 0).
 * @param context Blockstore, signal, mutable state, and ancestor CIDs.
 * @throws {DirectoryWalkError} On unsafe paths, conflicting/cyclic links,
 *   `too-deep`, `too-many-entries`, `total-size-exceeded`, unsupported entry
 *   kinds, unusable file sizes, or exporter failures (propagated).
 */
export async function visitDirectory(
  entry: {
    cid: { toString(): string };
    type: string;
    entries(options?: { signal?: AbortSignal }): AsyncIterable<{
      name: string;
      cid: { toString(): string };
    }>;
  },
  path: string,
  depth: number,
  context: VisitContext,
): Promise<void> {
  const { blockstore, signal, state, ancestors } = context;

  for await (const child of entry.entries({ signal })) {
    const childPath = path === "" ? child.name : `${path}/${child.name}`;
    if (!isSafePackageEntryPath(childPath)) {
      throw new DirectoryWalkError(
        "unsafe-path",
        `package entry path is unsafe: ${JSON.stringify(childPath)}`,
      );
    }
    if (state.seenExact.has(childPath) || state.seenCaseInsensitive.has(childPath.toLowerCase())) {
      throw new DirectoryWalkError(
        "conflicting-path",
        `package contains conflicting path ${childPath}`,
      );
    }
    state.entryCount += 1;
    if (state.entryCount > state.maxEntries) {
      throw new DirectoryWalkError(
        "too-many-entries",
        `package walk exceeded ${state.maxEntries} entries`,
      );
    }

    const childCid = child.cid.toString();
    if (ancestors.has(childCid)) {
      throw new DirectoryWalkError(
        "cyclic-link",
        `package directory link forms a cycle at ${childPath}`,
      );
    }

    const node = await exporter(child.cid as never, blockstore, { signal });
    if (node.type === "directory") {
      state.seenExact.add(childPath);
      state.seenCaseInsensitive.add(childPath.toLowerCase());
      state.directoryCount += 1;
      state.entries.push({ path: childPath, kind: "directory", cid: childCid });
      if (depth + 1 > state.maxDepth) {
        throw new DirectoryWalkError(
          "too-deep",
          `package walk exceeded depth ${state.maxDepth} at ${childPath}`,
        );
      }
      ancestors.add(childCid);
      await visitDirectory(node, childPath, depth + 1, context);
      ancestors.delete(childCid);
      continue;
    }
    if (!isFileLike(node)) {
      throw new DirectoryWalkError(
        "unsupported-entry",
        `package entry ${childPath} is not a file or directory (${node.type})`,
      );
    }

    const size = exactFileBytes(node, childPath);
    const newTotal = state.totalBytes + size;
    if (newTotal > state.maxTotalBytes) {
      throw new DirectoryWalkError(
        "total-size-exceeded",
        `package exceeds ${state.maxTotalBytes} bytes at ${childPath}`,
      );
    }
    state.totalBytes = newTotal;
    state.fileCount += 1;
    state.seenExact.add(childPath);
    state.seenCaseInsensitive.add(childPath.toLowerCase());
    state.entries.push({
      path: childPath,
      kind: "file",
      cid: childCid,
      sizeBytes: size,
    });
  }
}
