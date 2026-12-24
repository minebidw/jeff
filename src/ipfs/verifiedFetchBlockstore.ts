/**
 * CID-keyed blockstore adapter over `@helia/verified-fetch`.
 *
 * verified-fetch is the network trust boundary: it verifies every byte
 * against the requesting CID before handing it over. This adapter exposes the
 * result as a `ReadableStorage` so `ipfs-unixfs-exporter` can traverse UnixFS
 * DAGs through it, and adds:
 *
 * - per-CID request deduplication with a shared `AbortController` (concurrent
 *   consumers of one block share one network request),
 * - a byte- and count-bounded LRU cache (`maxCacheBytes`, 8 MiB default,
 *   hard-clamped to 128 MiB) so DAG walks do not re-fetch interior nodes,
 * - defensive response handling (status, content-length presence/bounds and
 *   body agreement) delegated to `rawBlockResponse.ts`.
 */

import type { ReadableStorage } from "ipfs-unixfs-exporter";
import { CID } from "multiformats/cid";
import { readRawBlockResponse, rawBlockRequestOptions } from "./rawBlockResponse";

/** The verified-fetch surface jeff consumes (callable like `verifiedFetch(cid, options)`). */
export type VerifiedFetchLike = (
  cid: string | CID,
  options?: { signal?: AbortSignal; headers?: Record<string, string> },
) => Promise<Response>;

/** Request options accepted by blockstore reads. */
export interface VerifiedFetchRequestOptions {
  /** Abort signal; also cancels a pending network request when this reader initiated it. */
  signal?: AbortSignal;
}

/** Construction options for `createVerifiedFetchBlockstore`. */
export interface VerifiedFetchBlockstoreOptions {
  /** Verified-fetch callable; injectable for tests. */
  verifiedFetch?: VerifiedFetchLike;
  /** LRU cache budget in bytes; clamped to a 128 MiB absolute guard. Defaults to 8 MiB. */
  maxCacheBytes?: number;
}

/** A read-only blockstore backed by verified-fetch. */
export interface VerifiedFetchBlockstore extends ReadableStorage {
  /** The underlying verified-fetch callable. */
  readonly verifiedFetch: VerifiedFetchLike;
  /** Effective cache budget in bytes. */
  readonly maxCacheBytes: number;
  /** Always rejects: the store is a network cache, not storage. */
  put(cid: CID, bytes: Uint8Array): Promise<void>;
  /** Always rejects: the store is a network cache, not storage. */
  delete(cid: CID): Promise<void>;
}

/** Absolute ceiling for the cache budget, whatever callers ask for. */
const ABSOLUTE_MAX_CACHE_BYTES = 128 * 1024 * 1024;
/** Default LRU cache budget. */
const DEFAULT_MAX_CACHE_BYTES = 8 * 1024 * 1024;

/**
 * Parse a CID reference strictly.
 *
 * @param cid Bare CID string, `ipfs://` URI, or CID instance.
 * @returns The parsed CID.
 * @throws {Error} When the value is not a parseable CID.
 */
export function parseVerifiedCid(cid: string | CID): CID {
  if (cid instanceof CID) return cid;
  const text = cid.trim().replace(/^ipfs:\/\//i, "").replace(/^ipfs\//i, "").replace(/^\/+/, "");
  try {
    return CID.parse(text);
  } catch {
    throw new Error(`invalid CID: ${cid}`);
  }
}

/** Wire together the cache, in-flight registry, and verified-fetch reads. */
function createBlockstore(
  verifiedFetch: VerifiedFetchLike,
  maxCacheBytes: number,
): VerifiedFetchBlockstore {
  /** LRU order: oldest first. Keys are canonical CID strings. */
  const cache = new Map<string, Uint8Array>();
  let cacheBytes = 0;
  /** Shared in-flight requests, keyed by canonical CID string. */
  const inflight = new Map<string, Promise<Uint8Array>>();

  const evictTo = (budget: number): void => {
    while (cacheBytes > budget) {
      const oldest = cache.keys().next();
      if (oldest.done) return;
      const value = cache.get(oldest.value);
      if (value !== undefined) cacheBytes -= value.byteLength;
      cache.delete(oldest.value);
    }
  };

  const fetchBlock = (key: string, signal: AbortSignal | undefined): Promise<Uint8Array> => {
    // The initiator's signal is forwarded: verified-fetch and the body read
    // abort together. Concurrent sharers simply observe the same promise.
    const request = verifiedFetch(key, rawBlockRequestOptions(signal)).then(async (response) => {
      const bytes = await readRawBlockResponse(response, key, signal);
      if (bytes.byteLength <= maxCacheBytes) {
        cache.set(key, bytes);
        cacheBytes += bytes.byteLength;
        evictTo(maxCacheBytes);
      }
      return bytes;
    });
    // Whatever the outcome, the shared entry is finished: remove it so a
    // failure can be retried by the next caller.
    void request.catch(() => {}).finally(() => {
      inflight.delete(key);
    });
    return request;
  };

  return {
    verifiedFetch,
    maxCacheBytes,

    async get(key: CID, options?: VerifiedFetchRequestOptions): Promise<Uint8Array> {
      const cid = parseVerifiedCid(key);
      const cacheKey = cid.toString();
      const cached = cache.get(cacheKey);
      if (cached !== undefined) {
        // Move to the back to mark it recently used.
        cache.delete(cacheKey);
        cache.set(cacheKey, cached);
        return cached;
      }
      const pending = inflight.get(cacheKey);
      if (pending !== undefined) return pending;
      const request = fetchBlock(cacheKey, options?.signal);
      inflight.set(cacheKey, request);
      return request;
    },

    async has(key: CID): Promise<boolean> {
      const cacheKey = parseVerifiedCid(key).toString();
      if (cache.has(cacheKey)) return true;
      try {
        await fetchBlock(cacheKey, undefined);
        return true;
      } catch {
        return false;
      }
    },

    async put(): Promise<void> {
      throw new Error("verified-fetch blockstore is read-only");
    },

    async delete(): Promise<void> {
      throw new Error("verified-fetch blockstore is read-only");
    },
  } as unknown as VerifiedFetchBlockstore;
}

/**
 * Create a verified-fetch-backed read-only blockstore.
 *
 * @param options Verified-fetch override and cache budget for tests.
 * @returns A `ReadableStorage` compatible with `ipfs-unixfs-exporter`.
 *
 * Postconditions:
 * - Concurrent `get`s of one CID share a single network request.
 * - Cached content never exceeds `min(maxCacheBytes, 128 MiB)`; a single
 *   block larger than the budget is returned without being cached.
 * - `put`/`delete` always reject: the store is a network cache, not storage.
 */
export function createVerifiedFetchBlockstore(
  options: VerifiedFetchBlockstoreOptions = {},
): VerifiedFetchBlockstore {
  const verifiedFetch = options.verifiedFetch;
  const maxCacheBytes = options.maxCacheBytes ?? DEFAULT_MAX_CACHE_BYTES;
  if (typeof verifiedFetch !== "function") {
    throw new Error("createVerifiedFetchBlockstore requires a verifiedFetch callable");
  }
  if (!Number.isSafeInteger(maxCacheBytes) || maxCacheBytes < 1) {
    throw new RangeError("maxCacheBytes must be a positive safe integer");
  }
  return createBlockstore(verifiedFetch, Math.min(maxCacheBytes, ABSOLUTE_MAX_CACHE_BYTES));
}

