import { describe, expect, it } from "vitest";
import {
  isCanonicalCidString,
  isPackageChunkWriteResult,
  isPackageDownloadFile,
  isPackageDownloadSnapshot,
  isPackageEntry,
  isPackageInventory,
  MAX_PACKAGE_ENTRIES,
  type PackageDownloadSnapshot,
  type PackageInventory,
} from "../../../src/shared/downloads";

const DIR_CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
const FILE_CID = "bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti";

function inventory(): PackageInventory {
  return {
    rootCid: DIR_CID,
    entries: [
      { path: "wasm", kind: "directory", cid: DIR_CID },
      { path: "wasm/app.wasm", kind: "file", cid: FILE_CID, sizeBytes: 5 },
      { path: "assets/empty.txt", kind: "file", cid: FILE_CID, sizeBytes: 0 },
    ],
    totalBytes: 5,
    fileCount: 2,
    directoryCount: 1,
  };
}

describe("isCanonicalCidString", () => {
  it("accepts canonical CIDs and rejects the rest", () => {
    expect(isCanonicalCidString(DIR_CID)).toBe(true);
    expect(isCanonicalCidString(FILE_CID)).toBe(true);
    expect(isCanonicalCidString("not-a-cid")).toBe(false);
    expect(isCanonicalCidString(DIR_CID.toUpperCase())).toBe(false);
    expect(isCanonicalCidString(42)).toBe(false);
    expect(isCanonicalCidString(null)).toBe(false);
  });
});

describe("isPackageEntry", () => {
  it("accepts files with size and directories without", () => {
    expect(isPackageEntry({ path: "wasm/app.wasm", kind: "file", cid: FILE_CID, sizeBytes: 5 })).toBe(true);
    expect(isPackageEntry({ path: "wasm", kind: "directory", cid: DIR_CID })).toBe(true);
    expect(isPackageEntry({ path: "wasm", kind: "directory", cid: DIR_CID, sizeBytes: 0 })).toBe(false);
    expect(isPackageEntry({ path: "wasm/app.wasm", kind: "file", cid: FILE_CID })).toBe(false);
  });

  it("rejects unsafe paths and non-canonical CIDs", () => {
    expect(isPackageEntry({ path: "../escape", kind: "file", cid: FILE_CID, sizeBytes: 1 })).toBe(false);
    expect(isPackageEntry({ path: "ok.bin", kind: "file", cid: "nope", sizeBytes: 1 })).toBe(false);
    expect(isPackageEntry({ path: "ok.bin", kind: "symlink", cid: FILE_CID, sizeBytes: 1 })).toBe(false);
    expect(isPackageEntry(null)).toBe(false);
  });
});

describe("isPackageInventory", () => {
  it("accepts a consistent inventory", () => {
    expect(isPackageInventory(inventory())).toBe(true);
  });

  it("rejects aggregate and duplicate-path violations", () => {
    expect(isPackageInventory({ ...inventory(), totalBytes: 4 })).toBe(false);
    expect(isPackageInventory({ ...inventory(), fileCount: 1 })).toBe(false);
    const duplicated = inventory();
    duplicated.entries.push({ ...duplicated.entries[1] });
    expect(isPackageInventory(duplicated)).toBe(false);
  });
});


describe("isPackageInventory: case clashes and caps", () => {
  it("rejects case-insensitive path collisions", () => {
    const caseClash = inventory();
    caseClash.entries.push({ path: "WASM/APP.WASM", kind: "file", cid: FILE_CID, sizeBytes: 1 });
    caseClash.totalBytes = 6;
    expect(isPackageInventory(caseClash)).toBe(false);
  });

  it("enforces entry and size caps", () => {
    const entries = Array.from({ length: MAX_PACKAGE_ENTRIES + 1 }, (_, i) => ({
      path: `d${i}/f.bin`,
      kind: "file" as const,
      cid: FILE_CID,
      sizeBytes: 1,
    }));
    const tooMany: PackageInventory = {
      rootCid: DIR_CID,
      entries,
      totalBytes: entries.length,
      fileCount: entries.length,
      directoryCount: 0,
    };
    expect(isPackageInventory(tooMany)).toBe(false);
    const tooBig: PackageInventory = {
      rootCid: DIR_CID,
      entries: [{ path: "huge.bin", kind: "file", cid: FILE_CID, sizeBytes: 8 * 1024 ** 3 + 1 }],
      totalBytes: 8 * 1024 ** 3 + 1,
      fileCount: 1,
      directoryCount: 0,
    };
    expect(isPackageInventory(tooBig)).toBe(false);
  });
});

describe("isPackageDownloadFile / Snapshot / ChunkWriteResult", () => {
  function snapshot(): PackageDownloadSnapshot {
    return {
      appId: "demo",
      packageCid: DIR_CID,
      inventory: inventory(),
      totalBytes: 5,
      persistedBytes: 3,
      fileCount: 2,
      completedFileCount: 1,
      files: [
        { path: "wasm/app.wasm", cid: FILE_CID, expectedBytes: 5, persistedBytes: 3, status: "partial" },
        { path: "assets/empty.txt", cid: FILE_CID, expectedBytes: 0, persistedBytes: 0, status: "complete" },
      ],
    };
  }

  it("accepts a consistent snapshot", () => {
    expect(isPackageDownloadSnapshot(snapshot())).toBe(true);
  });

  it("rejects snapshot inconsistencies", () => {
    expect(isPackageDownloadSnapshot({ ...snapshot(), appId: "../demo" })).toBe(false);
    expect(isPackageDownloadSnapshot({ ...snapshot(), persistedBytes: 4 })).toBe(false);
    const badStatus = snapshot();
    badStatus.files[0] = { ...badStatus.files[0], status: "complete" };
    expect(isPackageDownloadSnapshot(badStatus)).toBe(false);
    const missingFile: PackageDownloadSnapshot = { ...snapshot(), files: [snapshot().files[0]] };
    expect(isPackageDownloadSnapshot(missingFile)).toBe(false);
  });

  it("validates file status/size agreement", () => {
    expect(isPackageDownloadFile({ path: "f.bin", cid: FILE_CID, expectedBytes: 5, persistedBytes: 0, status: "pending" })).toBe(true);
    expect(isPackageDownloadFile({ path: "f.bin", cid: FILE_CID, expectedBytes: 5, persistedBytes: 5, status: "complete" })).toBe(true);
    expect(isPackageDownloadFile({ path: "f.bin", cid: FILE_CID, expectedBytes: 5, persistedBytes: 0, status: "partial" })).toBe(false);
    expect(isPackageDownloadFile({ path: "f.bin", cid: FILE_CID, expectedBytes: 5, persistedBytes: 6, status: "partial" })).toBe(false);
  });

  it("validates chunk acknowledgements", () => {
    expect(isPackageChunkWriteResult({ path: "wasm/app.wasm", persistedBytes: 3 })).toBe(true);
    expect(isPackageChunkWriteResult({ path: "../escape", persistedBytes: 3 })).toBe(false);
    expect(isPackageChunkWriteResult({ path: "wasm/app.wasm", persistedBytes: -1 })).toBe(false);
  });
});
