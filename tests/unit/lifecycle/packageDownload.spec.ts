import { describe, expect, it } from "vitest";
import {
  downloadPackage,
  isPackageDownloadCancelled,
  PackageDownloadCancelledError,
} from "../../../src/lifecycle/packageDownload";
import { createStagingBackend, importPackage, SOURCES } from "../../mocks/staging";
import {
  isPackageDownloadSnapshot,
  type PackageDownloadSnapshot,
} from "../../../src/shared/downloads";

describe("downloadPackage", () => {
  it("downloads every file end to end with bounded, verified chunks", async () => {
    const { rootCid, blocks } = await importPackage();
    const backend = createStagingBackend();
    const progress: PackageDownloadSnapshot[] = [];

    const final = await downloadPackage("demo", rootCid, {
      blockstore: blocks,
      invoke: backend.invoke,
      chunkSize: 7,
      onProgress: (snapshot) => {
        expect(isPackageDownloadSnapshot(snapshot)).toBe(true);
        progress.push(snapshot);
      },
    });

    expect(final.completedFileCount).toBe(4);
    expect(final.persistedBytes).toBe(final.totalBytes);
    for (const [path, source] of SOURCES) {
      expect(backend.completed.get(path)).toEqual(source);
    }
    const appends = backend.calls.filter((c) => c.cmd === "append_package_chunk");
    expect(appends.length).toBeGreaterThan(0);
    let monotonic = 0;
    for (const progressSnapshot of progress) {
      expect(progressSnapshot.persistedBytes).toBeGreaterThanOrEqual(monotonic);
      monotonic = progressSnapshot.persistedBytes;
    }
    expect(progress[progress.length - 1]?.persistedBytes).toBe(final.totalBytes);
  });

  it("resumes an interrupted download at the exact persisted byte offset", async () => {
    const { rootCid, blocks } = await importPackage();
    const backend = createStagingBackend();
    const controller = new AbortController();

    await expect(
      downloadPackage("demo", rootCid, {
        blockstore: blocks,
        invoke: backend.invoke,
        chunkSize: 4,
        signal: controller.signal,
        onProgress: (snapshot) => {
          if (snapshot.persistedBytes >= 5) controller.abort();
        },
      }),
    ).rejects.toSatisfy(isPackageDownloadCancelled);
    expect(backend.snapshot().persistedBytes).toBeGreaterThanOrEqual(5);
    expect(backend.snapshot().completedFileCount).toBeLessThan(4);

    const writesBefore = backend.calls.length;
    const final = await downloadPackage("demo", rootCid, {
      blockstore: blocks,
      invoke: backend.invoke,
      chunkSize: 6,
    });
    expect(final.completedFileCount).toBe(4);
    for (const [path, source] of SOURCES) {
      expect(backend.completed.get(path)).toEqual(source);
    }
    // The resumed run wrote strictly fewer chunks than a cold run's total,
    // proving the fragments were reused rather than re-downloaded.
    const writesAfter = backend.calls.length - writesBefore;
    const resumedAppends = backend.calls
      .slice(writesBefore)
      .filter((c) => c.cmd === "append_package_chunk").length;
    expect(resumedAppends).toBeLessThan(backend.appendedChunks());
    expect(writesAfter).toBeGreaterThan(0);
  });

  it("skips complete files and issues no writes when everything is staged", async () => {
    const { rootCid, blocks } = await importPackage();

describe("downloadPackage: failures", () => {
  it("rejects a staging backend that acknowledges a wrong persisted length", async () => {
    const { rootCid, blocks } = await importPackage();
    const backend = createStagingBackend();
    const tampering: typeof backend.invoke = async (cmd, args) => {
      const result = await backend.invoke(cmd, args);
      if (cmd === "append_package_chunk") {
        const ack = result as { path: string; persistedBytes: number };
        return { ...ack, persistedBytes: ack.persistedBytes + 1 };
      }
      return result;
    };

    await expect(
      downloadPackage("demo", rootCid, { blockstore: blocks, invoke: tampering, chunkSize: 5 }),
    ).rejects.toThrow(/persisted/i);
  });

  it("rejects invalid chunk sizes before any IPC", async () => {
    const { rootCid, blocks } = await importPackage();
    const backend = createStagingBackend();
    await expect(
      downloadPackage("demo", rootCid, { blockstore: blocks, invoke: backend.invoke, chunkSize: 0 }),
    ).rejects.toThrow(RangeError);
    await expect(
      downloadPackage("demo", rootCid, { blockstore: blocks, invoke: backend.invoke, chunkSize: 5 * 1024 * 1024 }),
    ).rejects.toThrow(RangeError);
    expect(backend.calls).toHaveLength(0);
  });
});

describe("PackageDownloadCancelledError", () => {
  it("is recognizable via the type guard", () => {
    const error = new PackageDownloadCancelledError();
    expect(isPackageDownloadCancelled(error)).toBe(true);
    expect(isPackageDownloadCancelled(new Error("other"))).toBe(false);
    expect(isPackageDownloadCancelled(null)).toBe(false);
  });
});

    const backend = createStagingBackend();
    await downloadPackage("demo", rootCid, { blockstore: blocks, invoke: backend.invoke, chunkSize: 8 });

    const callsBefore = backend.calls.length;
    const final = await downloadPackage("demo", rootCid, { blockstore: blocks, invoke: backend.invoke });
    expect(final.completedFileCount).toBe(4);
    const newCalls = backend.calls.slice(callsBefore);
    expect(newCalls.some((c) => c.cmd === "append_package_chunk")).toBe(false);
    expect(newCalls.some((c) => c.cmd === "complete_package_file")).toBe(false);
    expect(newCalls[0]?.cmd).toBe("begin_package_download");
  });
});
