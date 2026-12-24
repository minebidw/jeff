/**
 * Test mocks emulating the Rust staged-download IPC contract in memory:
 * offset-checked chunk appends, exact-size completion, and reconciliation
 * that preserves persisted fragments across "restarts".
 */

import { MemoryBlockstore } from "blockstore-core/memory";
import { importer, type ImportCandidate } from "ipfs-unixfs-importer";
import { base64ToBytes } from "../../src/shared/bytes";
import type { PackageDownloadSnapshot, PackageInventory } from "../../src/shared/downloads";
import { createMockInvoke, type MockInvoke } from "./tauri";

/** Source bytes for one package file, tracked by staging path. */
export const SOURCES = new Map<string, Uint8Array>([
  [
    "wasm/app.wasm",
    Uint8Array.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
  ],
  ["assets/data.bin", Uint8Array.from({ length: 50 }, (_, i) => (i * 7) % 251)],
  ["usr/empty.txt", new Uint8Array(0)],
  ["shaders/basic.frag", new TextEncoder().encode("void main() {}")],
]);

/** Import the demo package into an in-memory blockstore; returns the root CID. */
export async function importPackage(): Promise<{ rootCid: string; blocks: MemoryBlockstore }> {
  const blocks = new MemoryBlockstore();
  const candidates: ImportCandidate[] = [...SOURCES.entries()].map(([path, content]) => ({
    path: `pkg/${path}`,
    content,
  }));
  let rootCid: string | undefined;
  for await (const result of importer(candidates, blocks, { rawLeaves: true, cidVersion: 1 })) {
    if (result.path === "pkg") rootCid = result.cid.toString();
  }
  if (rootCid === undefined) throw new Error("importer did not yield the package root");
  return { rootCid, blocks };
}

export interface StagingBackend {
  /** `InvokeFn` routing to the in-memory staging commands. */
  invoke: MockInvoke["fn"];
  /** Recorded command calls. */
  calls: MockInvoke["calls"];
  /** In-flight `.part` fragments by path. */
  parts: Map<string, Uint8Array>;
  /** Completed staged files by path. */
  completed: Map<string, Uint8Array>;
  /** Total chunks accepted so far (cold-run reference for resume asserts). */
  appendedChunks(): number;
  /** Current disk-reconciled snapshot. */
  snapshot(): PackageDownloadSnapshot;
}

/**
 * Create an in-memory staging backend faithful to the Rust contract the
 * orchestrator relies on.
 *
 * @param appId App id baked into returned snapshots (defaults to `"demo"`).
 */
export function createStagingBackend(appId = "demo"): StagingBackend {
  let inventory: PackageInventory | null = null;
  const parts = new Map<string, Uint8Array>();
  const completed = new Map<string, Uint8Array>();
  let appendedChunks = 0;

  function fileSize(path: string): number {
    const entry = inventory?.entries.find((e) => e.path === path && e.kind === "file");
    if (entry === undefined || entry.sizeBytes === undefined) {
      throw new Error(`mock: unknown file ${path}`);
    }
    return entry.sizeBytes;
  }

  function snapshot(): PackageDownloadSnapshot {
    if (inventory === null) throw new Error("mock: begin_package_download not called");
    const files = inventory.entries
      .filter((entry) => entry.kind === "file")
      .map((entry) => {
        const expected = entry.sizeBytes ?? 0;
        if (completed.has(entry.path)) {
          return {
            path: entry.path,
            cid: entry.cid,
            expectedBytes: expected,
            persistedBytes: expected,
            status: "complete" as const,
          };
        }
        const persisted = parts.get(entry.path)?.byteLength ?? 0;
        const status = persisted === 0 ? ("pending" as const) : ("partial" as const);
        return {
          path: entry.path,
          cid: entry.cid,
          expectedBytes: expected,
          persistedBytes: persisted,
          status,
        };
      });
    const persistedBytes = files.reduce((sum, f) => sum + f.persistedBytes, 0);
    const completedFileCount = files.filter((f) => f.status === "complete").length;
    return {
      appId,
      packageCid: inventory.rootCid,
      inventory,
      totalBytes: inventory.totalBytes,
      persistedBytes,
      fileCount: inventory.fileCount,
      completedFileCount,
      files,
    };
  }


  const mock = createMockInvoke({
    begin_package_download: (args) => {
      inventory = args?.inventory as PackageInventory;
      return snapshot();
    },
    append_package_chunk: (args) => {
      const { path, offset, chunkBase64 } = args as {
        path: string;
        offset: number;
        chunkBase64: string;
      };
      const chunk = base64ToBytes(chunkBase64);
      appendedChunks += 1;
      if (completed.has(path)) return { path, persistedBytes: completed.get(path)!.byteLength };
      const existing = parts.get(path);
      if (existing === undefined && offset !== 0) {
        throw new Error(`mock: missing part at offset ${offset}`);
      }
      if (existing !== undefined && existing.byteLength !== offset) {
        throw new Error(`mock: offset conflict (${existing.byteLength} != ${offset})`);
      }
      const merged = new Uint8Array(offset + chunk.byteLength);
      if (existing !== undefined) merged.set(existing);
      merged.set(chunk, offset);
      parts.set(path, merged);
      return { path, persistedBytes: merged.byteLength };
    },
    complete_package_file: (args) => {
      const path = args?.path as string;
      const expected = fileSize(path);
      const part = parts.get(path);
      if (part !== undefined) {
        if (part.byteLength !== expected) throw new Error("mock: wrong part size");
        completed.set(path, part);
        parts.delete(path);
      } else if (!completed.has(path) && expected !== 0) {
        throw new Error("mock: missing part");
      } else {
        completed.set(path, new Uint8Array(expected));
      }
      return snapshot();
    },
    read_package_download: () => snapshot(),
  });

  return {
    invoke: mock.fn,
    calls: mock.calls,
    parts,
    completed,
    appendedChunks: () => appendedChunks,
    snapshot,
  };
}
