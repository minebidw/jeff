import { describe, expect, it, vi } from "vitest";
import { CID } from "multiformats/cid";
import { sha256 } from "multiformats/hashes/sha2";
import {
  createVerifiedFetchBlockstore,
  parseVerifiedCid,
} from "../../../src/ipfs/verifiedFetchBlockstore";
import { MAX_RAW_BLOCK_BYTES, RAW_BLOCK_ACCEPT } from "../../../src/ipfs/rawBlockResponse";

const CID_A = "bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti";

/** Build a Response carrying `bytes` with a correct content-length header. */
function blockResponse(bytes: Uint8Array, overrides: Partial<Response> = {}): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ "content-length": String(bytes.byteLength) }),
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    ...overrides,
  } as unknown as Response;
}

describe("parseVerifiedCid", () => {
  it("accepts bare CIDs, ipfs:// URIs, and CID instances", () => {
    expect(parseVerifiedCid(CID_A).toString()).toBe(CID_A);
    expect(parseVerifiedCid(`ipfs://${CID_A}`).toString()).toBe(CID_A);
    expect(parseVerifiedCid(`/${CID_A}`).toString()).toBe(CID_A);
    expect(parseVerifiedCid(CID.parse(CID_A)).toString()).toBe(CID_A);
  });

  it("rejects garbage", () => {
    expect(() => parseVerifiedCid("nope")).toThrow();
    expect(() => parseVerifiedCid("")).toThrow();
  });
});

describe("createVerifiedFetchBlockstore", () => {
  it("requires a verifiedFetch callable", () => {
    expect(() => createVerifiedFetchBlockstore({})).toThrow(/verifiedFetch/);
  });

  it("fetches raw blocks via verified-fetch with the Accept header", async () => {
    const bytes = new TextEncoder().encode("block bytes");
    const verifiedFetch = vi.fn().mockResolvedValue(blockResponse(bytes));
    const blocks = createVerifiedFetchBlockstore({ verifiedFetch });

    const result = await blocks.get(CID.parse(CID_A));
    expect(result).toEqual(bytes);
    expect(verifiedFetch).toHaveBeenCalledTimes(1);
    const [, options] = verifiedFetch.mock.calls[0];
    expect(options?.headers?.accept).toBe(RAW_BLOCK_ACCEPT);
  });

  it("serves repeat reads from the cache without new requests", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const verifiedFetch = vi.fn().mockResolvedValue(blockResponse(bytes));
    const blocks = createVerifiedFetchBlockstore({ verifiedFetch });

    await blocks.get(CID.parse(CID_A));
    await blocks.get(CID.parse(CID_A));
    expect(verifiedFetch).toHaveBeenCalledTimes(1);
  });

  it("deduplicates concurrent reads of the same block into one request", async () => {
    const bytes = new Uint8Array([9, 8, 7]);
    let release: (value: Response) => void = () => {};
    const gate = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const verifiedFetch = vi.fn().mockReturnValue(gate);
    const blocks = createVerifiedFetchBlockstore({ verifiedFetch });

    const first = blocks.get(CID.parse(CID_A));
    const second = blocks.get(CID.parse(CID_A));
    expect(verifiedFetch).toHaveBeenCalledTimes(1);
    release(blockResponse(bytes));
    await expect(first).resolves.toEqual(bytes);
    await expect(second).resolves.toEqual(bytes);
  });

  it("rejects non-OK responses and oversized content-lengths", async () => {
    const failing = createVerifiedFetchBlockstore({
      verifiedFetch: vi.fn().mockResolvedValue(blockResponse(new Uint8Array(0), { ok: false, status: 504 })),
    });
    await expect(failing.get(CID.parse(CID_A))).rejects.toThrow(/504/);

    const huge = new Uint8Array(MAX_RAW_BLOCK_BYTES + 1);
    const oversized = createVerifiedFetchBlockstore({
      verifiedFetch: vi.fn().mockResolvedValue(blockResponse(huge)),
    });
    await expect(oversized.get(CID.parse(CID_A))).rejects.toThrow(/exceeds/);
  });

  it("evicts least-recently-used blocks when the cache budget is exceeded", async () => {
    const makeBlock = async (seed: string) =>
      new Uint8Array(await sha256.encode(new TextEncoder().encode(seed)));
    const blockA = await makeBlock("A");
    const blockB = await makeBlock("B");
    const cidA = CID.parse(CID_A);
    // Deterministic second CID: derive one from content instead of hand-writing it.
    const cidFromB = CID.createV1(0x55, await sha256.digest(new TextEncoder().encode("B")));

    const responses = new Map<string, Uint8Array>([
      [cidA.toString(), blockA],
      [cidFromB.toString(), blockB],
    ]);
    const verifiedFetch = vi.fn(async (cid: string) =>
      blockResponse(responses.get(cid) ?? new Uint8Array(0)),
    );
    // Budget fits one 32-byte block only.
    const blocks = createVerifiedFetchBlockstore({ verifiedFetch, maxCacheBytes: 40 });

    await blocks.get(cidA);
    await blocks.get(cidFromB); // evicts A
    await blocks.get(cidA); // A is re-fetched (3rd call), evicting B
    expect(verifiedFetch).toHaveBeenCalledTimes(3);
    // Under the tiny budget LRU thrashing is expected: B re-fetches too.
    await blocks.get(cidFromB);
    expect(verifiedFetch).toHaveBeenCalledTimes(4);
  });

  it("rejects put and delete", async () => {
    const blocks = createVerifiedFetchBlockstore({
      verifiedFetch: vi.fn(),
    });
    await expect(blocks.put(CID.parse(CID_A), new Uint8Array(1))).rejects.toThrow(/read-only/);
    await expect(blocks.delete(CID.parse(CID_A))).rejects.toThrow(/read-only/);
  });
});
