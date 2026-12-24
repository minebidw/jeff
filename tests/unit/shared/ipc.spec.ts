import { describe, expect, it, vi } from "vitest";
import { commands } from "../../../src/shared/ipc";
import { createMockInvoke } from "../../mocks/tauri";

const VALID_CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
const FILE_CID = "bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti";

function inventory() {
  return {
    rootCid: VALID_CID,
    entries: [
      { path: "wasm", kind: "directory", cid: VALID_CID },
      { path: "wasm/app.wasm", kind: "file", cid: FILE_CID, sizeBytes: 5 },
    ],
    totalBytes: 5,
    fileCount: 1,
    directoryCount: 1,
  };
}

function snapshot() {
  return {
    appId: "demo",
    packageCid: VALID_CID,
    inventory: inventory(),
    totalBytes: 5,
    persistedBytes: 3,
    fileCount: 1,
    completedFileCount: 0,
    files: [
      { path: "wasm/app.wasm", cid: FILE_CID, expectedBytes: 5, persistedBytes: 3, status: "partial" },
    ],
  };
}

describe("legacy module install IPC", () => {
  it("installs a legacy module and validates the payload", async () => {
    const mock = createMockInvoke({
      install_app: () => ({ id: "demo", sizeBytes: 10 }),
    });
    const installed = await commands.installApp("demo", "AAECAw==", mock.fn);
    expect(installed).toEqual({ id: "demo", sizeBytes: 10 });
    expect(mock.calls[0]).toEqual({
      cmd: "install_app",
      args: { appId: "demo", wasmBase64: "AAECAw==" },
    });
  });

  it("preserves optional metadata returned by Rust", async () => {
    const mock = createMockInvoke({
      install_app: () => ({ id: "demo", sizeBytes: 10, name: "Demo" }),
    });
    expect(await commands.installApp("demo", "AA==", mock.fn)).toEqual({
      id: "demo",
      sizeBytes: 10,
      name: "Demo",
    });
  });


describe("staged-download IPC wrappers", () => {
  it("begins a download and validates the command arguments and response", async () => {
    const mock = vi.fn().mockResolvedValue(snapshot());
    const result = await commands.beginPackageDownload("demo", VALID_CID, inventory(), mock);

    expect(result).toEqual(snapshot());
    expect(mock).toHaveBeenCalledWith("begin_package_download", {
      appId: "demo",
      packageCid: VALID_CID,
      inventory: inventory(),
    });
  });

  it("writes a chunk and reports the persisted length", async () => {
    const mock = vi.fn().mockResolvedValue({ path: "wasm/app.wasm", persistedBytes: 3 });
    const result = await commands.appendPackageChunk(
      "demo",
      VALID_CID,
      "wasm/app.wasm",
      0,
      "AAECAw==",
      mock,
    );

    expect(result).toEqual({ path: "wasm/app.wasm", persistedBytes: 3 });
    expect(mock).toHaveBeenCalledWith("append_package_chunk", {
      appId: "demo",
      packageCid: VALID_CID,
      path: "wasm/app.wasm",
      offset: 0,
      chunkBase64: "AAECAw==",
    });
  });

  it("routes read/list/complete/discard and validates responses", async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(snapshot())
      .mockResolvedValueOnce([snapshot()])
      .mockResolvedValueOnce(snapshot())
      .mockResolvedValueOnce("discarded");

    await expect(commands.readPackageDownload("demo", VALID_CID, mock)).resolves.toEqual(snapshot());
    await expect(commands.listPackageDownloads(mock)).resolves.toEqual([snapshot()]);
    await expect(commands.completePackageFile("demo", VALID_CID, "wasm/app.wasm", mock)).resolves.toEqual(snapshot());
    await expect(commands.discardPackageDownload("demo", VALID_CID, mock)).resolves.toBe("discarded");

    expect(mock).toHaveBeenNthCalledWith(2, "list_package_downloads");
    expect(mock).toHaveBeenNthCalledWith(3, "complete_package_file", {
      appId: "demo",
      packageCid: VALID_CID,
      path: "wasm/app.wasm",
    });
    expect(mock).toHaveBeenNthCalledWith(4, "discard_package_download", {
      appId: "demo",
      packageCid: VALID_CID,
    });
  });

  it("rejects unsafe staging arguments before any IPC", async () => {
    const invoke = vi.fn();
    const badInventory = { ...inventory(), totalBytes: 4 };

    await expect(commands.beginPackageDownload("../demo", VALID_CID, inventory(), invoke)).rejects.toThrow();
    await expect(commands.beginPackageDownload("demo", "not-a-cid", inventory(), invoke)).rejects.toThrow();
    await expect(commands.beginPackageDownload("demo", VALID_CID, badInventory, invoke)).rejects.toThrow();
    await expect(commands.appendPackageChunk("demo", VALID_CID, "../escape", 0, "AA==", invoke)).rejects.toThrow();
    await expect(commands.appendPackageChunk("demo", VALID_CID, "wasm/app.wasm", -1, "AA==", invoke)).rejects.toThrow();
    await expect(commands.appendPackageChunk("demo", VALID_CID, "wasm/app.wasm", 0, "!!", invoke)).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("package-install IPC wrappers", () => {
  it("installs a staged package and keeps the reported entry point", async () => {
    const mock = createMockInvoke({
      install_package: () => ({ id: "demo", sizeBytes: 10, entryPoint: "wasm/app.wasm" }),
    });

    const installed = await commands.installPackage("demo", VALID_CID, mock.fn);

    expect(installed).toEqual({ id: "demo", sizeBytes: 10, entryPoint: "wasm/app.wasm" });
    expect(mock.calls[0]).toEqual({
      cmd: "install_package",
      args: { appId: "demo", packageCid: VALID_CID },
    });
  });

  it("keeps entryPoint absent for legacy installs", async () => {
    const mock = createMockInvoke({ install_package: () => ({ id: "demo", sizeBytes: 3 }) });

    const installed = await commands.installPackage("demo", VALID_CID, mock.fn);

    expect(installed).toEqual({ id: "demo", sizeBytes: 3 });
    expect("entryPoint" in installed).toBe(false);
  });

  it("rejects unsafe install arguments before IPC", async () => {
    const mock = createMockInvoke();
    await expect(commands.installPackage("../demo", VALID_CID, mock.fn)).rejects.toThrow();
    await expect(commands.installPackage("demo", "not-a-cid", mock.fn)).rejects.toThrow();
    expect(mock.calls).toHaveLength(0);
  });
});

describe("commands.startApp entry parameter", () => {
  it("passes an explicit wasm entry to Rust", async () => {
    const mock = createMockInvoke({ start_app: () => "completed" });

    await expect(commands.startApp("demo", "wasm/app.wasm", mock.fn)).resolves.toBe("completed");
    expect(mock.calls[0]).toEqual({
      cmd: "start_app",
      args: { appId: "demo", entry: "wasm/app.wasm" },
    });
  });

  it("omits the entry key when starting the default entry point", async () => {
    const mock = createMockInvoke({ start_app: () => "completed" });

    await expect(commands.startApp("demo", undefined, mock.fn)).resolves.toBe("completed");
    expect(mock.calls[0]).toEqual({ cmd: "start_app", args: { appId: "demo" } });
  });

  it("rejects unsafe entries and ids before IPC", async () => {
    const mock = createMockInvoke({ start_app: () => "completed" });
    await expect(commands.startApp("demo", "../escape.wasm", mock.fn)).rejects.toThrow();
    await expect(commands.startApp("demo", "assets/data.bin", mock.fn)).rejects.toThrow();
    await expect(commands.startApp("demo", "wasm/app.txt", mock.fn)).rejects.toThrow();
    await expect(commands.startApp("../demo", "wasm/app.wasm", mock.fn)).rejects.toThrow();
    expect(mock.calls).toHaveLength(0);
  });
});

  it("keeps name and version absent when Rust omits them", async () => {
    const mock = createMockInvoke({ list_apps: () => [{ id: "a", sizeBytes: 1 }] });
    for (const app of await commands.listApps(mock.fn)) {
      expect("name" in app).toBe(false);
      expect("version" in app).toBe(false);
    }
  });

  it("preserves optional metadata on every entry and rejects malformed ones", async () => {
    const mock = createMockInvoke({
      list_apps: () => [
        { id: "demo", sizeBytes: 10, name: "Demo" },
        { id: "other", sizeBytes: 20, version: "2.3.4" },
      ],
    });

    const apps = await commands.listApps(mock.fn);

    expect(apps).toEqual([
      { id: "demo", sizeBytes: 10, name: "Demo" },
      { id: "other", sizeBytes: 20, version: "2.3.4" },
    ]);
  });

  it("rejects malformed InstalledApp payloads", async () => {
    const mock = createMockInvoke({ list_apps: () => [{ id: 5, sizeBytes: "no" }] });
    await expect(commands.listApps(mock.fn)).rejects.toThrow();
  });
});
