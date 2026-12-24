import { describe, expect, it } from "vitest";
import { MemoryBlockstore } from "blockstore-core/memory";
import { importBytes, importDirectory, importer, type ImportCandidate, type ImporterOptions } from "ipfs-unixfs-importer";
import { fixedSize } from "ipfs-unixfs-importer/chunker";
import {
  buildPackageInventory,
  DirectoryWalkError,
  streamPackageFile,
} from "../../../src/ipfs/directory";
import { isPackageInventory } from "../../../src/shared/downloads";

async function importPackage(
  rootName: string,
  candidates: ImportCandidate[],
  options: ImporterOptions = {},
): Promise<{ rootCid: string; blocks: MemoryBlockstore }> {
  const blocks = new MemoryBlockstore();
  let rootCid: string | undefined;
  for await (const result of importer(
    candidates,
    blocks,
    { rawLeaves: true, cidVersion: 1, ...options },
  )) {
    if (result.path === rootName) rootCid = result.cid.toString();
  }
  if (rootCid === undefined) throw new Error("importer did not yield the package root");
  return { rootCid, blocks };
}

async function importEmptyDirectory(
  rootName: string,
): Promise<{ rootCid: string; blocks: MemoryBlockstore }> {
  const blocks = new MemoryBlockstore();
  const result = await importDirectory({ path: rootName }, blocks, { cidVersion: 1 });
  return { rootCid: result.cid.toString(), blocks };
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function expectWalkError(
  promise: Promise<unknown> | AsyncGenerator<unknown>,
  code: DirectoryWalkError["code"],
): Promise<void> {
  try {
    // Async generators are not promises: they resolve trivially until driven.
    const iterable = promise as AsyncGenerator<unknown>;
    if (typeof iterable[Symbol.asyncIterator] === "function") {
      for await (const _ of iterable) {
        // Drain the stream.
      }
    } else {
      await promise;
    }
    throw new Error(`expected ${code} error, but promise resolved`);
  } catch (error) {
    expect(error).toBeInstanceOf(DirectoryWalkError);
    expect((error as DirectoryWalkError).code).toBe(code);
  }
}

describe("buildPackageInventory", () => {
  it("inventories nested files, empty files, and empty directories", async () => {
    const bytes = new TextEncoder().encode("hello package");
    const { rootCid, blocks } = await importPackage("pkg", [
      { path: "pkg/wasm/app.wasm", content: bytes },
      { path: "pkg/assets/empty.txt", content: new Uint8Array(0) },
      { path: "pkg/shaders/basic.frag", content: new TextEncoder().encode("void main() {}") },
    ]);

    const inventory = await buildPackageInventory(rootCid, blocks);
    expect(inventory.rootCid).toBe(rootCid);
    expect(isPackageInventory(inventory)).toBe(true);
    expect(inventory.totalBytes).toBe(bytes.byteLength + 0 + 14);
    expect(inventory.fileCount).toBe(3);
    expect(inventory.directoryCount).toBe(3); // wasm, assets, shaders
    expect(inventory.entries.map((e) => e.path)).toEqual(
      expect.arrayContaining(["wasm/app.wasm", "assets/empty.txt", "shaders/basic.frag"]),
    );
  });

  it("accepts an empty package directory", async () => {
    const { rootCid, blocks } = await importEmptyDirectory("empty-package");
    const inventory = await buildPackageInventory(rootCid, blocks);
    expect(inventory.entries).toEqual([]);
    expect(inventory.totalBytes).toBe(0);
    expect(inventory.fileCount).toBe(0);
    expect(inventory.directoryCount).toBe(0);
  });

  it("rejects a file as the package root", async () => {
    const blocks = new MemoryBlockstore();
    const result = await importBytes(new TextEncoder().encode("lone"), blocks, { cidVersion: 1, rawLeaves: true });
    await expectWalkError(
      buildPackageInventory(result.cid.toString(), blocks),
      "root-must-be-directory",
    );
  });
});


describe("buildPackageInventory: limits", () => {
  it("enforces depth, entry, and total-size limits", async () => {
    const one = new TextEncoder().encode("x");
    const nested = await importPackage("pkg", [
      { path: "pkg/a/b/c/deep.wasm", content: one },
    ]);
    await expectWalkError(
      buildPackageInventory(nested.rootCid, nested.blocks, { maxDepth: 2 }),
      "too-deep",
    );

    const many = await importPackage(
      "pkg",
      Array.from({ length: 6 }, (_, i) => ({
        path: `pkg/f${i}.bin`,
        content: one,
      })),
    );
    await expectWalkError(
      buildPackageInventory(many.rootCid, many.blocks, { maxEntries: 3 }),
      "too-many-entries",
    );

    const sized = await importPackage("pkg", [
      { path: "pkg/blob.bin", content: new Uint8Array(10) },
    ]);
    await expectWalkError(
      buildPackageInventory(sized.rootCid, sized.blocks, { maxTotalBytes: 4 }),
      "total-size-exceeded",
    );
  });

  it("rejects invalid limits with RangeError", async () => {
    const { rootCid, blocks } = await importEmptyDirectory("limits");
    await expect(buildPackageInventory(rootCid, blocks, { maxDepth: 0 })).rejects.toThrow(RangeError);
    await expect(buildPackageInventory(rootCid, blocks, { maxEntries: -1 })).rejects.toThrow(RangeError);
  });
});

describe("streamPackageFile", () => {
  it("streams an exact byte range across UnixFS block boundaries", async () => {
    const bytes = Uint8Array.from({ length: 20 }, (_, i) => i);
    const { rootCid, blocks } = await importPackage(
      "pkg",
      [{ path: "pkg/blob.bin", content: bytes }],
      { chunker: fixedSize({ chunkSize: 4 }) },
    );

    const chunks: Uint8Array[] = [];
    for await (const chunk of streamPackageFile(rootCid, "blob.bin", blocks, {
      offset: 3,
      length: 8,
    })) {
      chunks.push(chunk);
    }
    expect(concat(chunks)).toEqual(bytes.subarray(3, 11));
  });

  it("streams a whole file and empty files", async () => {
    const bytes = new TextEncoder().encode("hello.txt body");
    const { rootCid, blocks } = await importPackage("pkg", [
      { path: "pkg/hello.txt", content: bytes },
      { path: "pkg/empty.txt", content: new Uint8Array(0) },
    ]);

    const chunks: Uint8Array[] = [];
    for await (const chunk of streamPackageFile(rootCid, "hello.txt", blocks)) {
      chunks.push(chunk);
    }
    expect(concat(chunks)).toEqual(bytes);

    const empty: Uint8Array[] = [];
    for await (const chunk of streamPackageFile(rootCid, "empty.txt", blocks)) {
      empty.push(chunk);
    }
    expect(empty).toHaveLength(0);
  });

  it("rejects unsafe paths, missing files, and out-of-range offsets", async () => {
    const bytes = new TextEncoder().encode("12345678");
    const { rootCid, blocks } = await importPackage("pkg", [
      { path: "pkg/blob.bin", content: bytes },
    ]);

    await expectWalkError(streamPackageFile(rootCid, "../escape", blocks), "unsafe-path");
    await expectWalkError(streamPackageFile(rootCid, "missing.bin", blocks), "not-a-file");
    await expectWalkError(
      streamPackageFile(rootCid, "blob.bin", blocks, { offset: 100 }),
      "invalid-file-range",
    );
    await expectWalkError(
      streamPackageFile(rootCid, "blob.bin", blocks, { offset: 6, length: 10 }),
      "invalid-file-range",
    );
  });

  it("rejects invalid offsets and concurrency", async () => {
    const { rootCid, blocks } = await importPackage("pkg", [
      { path: "pkg/blob.bin", content: new TextEncoder().encode("data") },
    ]);
    await expect(
      streamPackageFile(rootCid, "blob.bin", blocks, { offset: -1 }).next(),
    ).rejects.toThrow(RangeError);
    await expect(
      streamPackageFile(rootCid, "blob.bin", blocks, { blockReadConcurrency: 0 }).next(),
    ).rejects.toThrow(RangeError);
  });
});
