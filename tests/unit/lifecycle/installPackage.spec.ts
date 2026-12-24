import { describe, expect, it, vi } from "vitest";
import { installPackageApp, type InstallLicenseGate } from "../../../src/lifecycle/installPackage";
import { parseAppPackageManifest } from "../../../src/lifecycle/manifest";
import { createStagingBackend, importPackage } from "../../mocks/staging";
import type { LicenseContractReader, LicenseRef } from "../../../src/blockchain/license";

const MANIFEST = parseAppPackageManifest({
  name: "Demo App",
  packageCid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
});

const LICENSE: LicenseRef = {
  contractAddress: "0x1111111111111111111111111111111111111111",
  tokenId: "7",
};
const OWNER = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function fakeReader(owned: boolean) {
  const isLicenseOwnedBy = vi.fn().mockResolvedValue(owned);
  return { reader: { isLicenseOwnedBy } as unknown as LicenseContractReader, isLicenseOwnedBy };
}

describe("installPackageApp", () => {
  it("downloads then installs and reports every phase", async () => {
    const { rootCid, blocks } = await importPackage();
    const backend = createStagingBackend();
    const phases: string[] = [];
    const installArgs: Array<{ appId: string; packageCid: string }> = [];
    const manifest = { ...MANIFEST, packageCid: rootCid };
    const invoke: typeof backend.invoke = (cmd, args) => {
      if (cmd === "install_package") {
        // Rust only installs fully staged downloads.
        expect(backend.snapshot().completedFileCount).toBe(4);
        installArgs.push({ ...(args as { appId: string; packageCid: string }) });
        return Promise.resolve({
          id: "demo",
          sizeBytes: backend.snapshot().totalBytes,
          entryPoint: "wasm/app.wasm",
        });
      }
      return backend.invoke(cmd, args);
    };

    const installed = await installPackageApp("demo", manifest, {
      blockstore: blocks,
      invoke,
      onPhase: (phase) => phases.push(phase),
    });

    expect(phases).toEqual(["downloading", "installing", "installed"]);
    expect(installed).toEqual({
      id: "demo",
      sizeBytes: backend.snapshot().totalBytes,
      entryPoint: "wasm/app.wasm",
    });
    expect(installArgs).toHaveLength(1);
    expect(installArgs[0]).toEqual({ appId: "demo", packageCid: rootCid });
    // Rust discards staging itself on success; TS must not double-delete.
    expect(backend.calls.some((c) => c.cmd === "discard_package_download")).toBe(false);
  });

  it("verifies license ownership before any IPC when a gate is injected", async () => {
    const { rootCid, blocks } = await importPackage();
    const backend = createStagingBackend();
    const { reader, isLicenseOwnedBy } = fakeReader(true);
    const gate: InstallLicenseGate = { reader, license: LICENSE, ownerAddress: OWNER };
    const phases: string[] = [];
    const invoke: typeof backend.invoke = (cmd, args) => {
      if (cmd === "install_package") {
        return Promise.resolve({ id: "demo", sizeBytes: 1, entryPoint: "wasm/app.wasm" });
      }
      return backend.invoke(cmd, args);
    };

    await installPackageApp(
      "demo",
      { ...MANIFEST, packageCid: rootCid },
      {
        blockstore: blocks,
        invoke,
        license: gate,
        onPhase: (phase) => phases.push(phase),
      },
    );

    expect(phases[0]).toBe("verifying");
    expect(isLicenseOwnedBy).toHaveBeenCalledWith(LICENSE.contractAddress, LICENSE.tokenId, OWNER);
    expect(backend.calls.length).toBeGreaterThan(0);
  });

  it("refuses to touch IPC when the license is not owned", async () => {
    const { rootCid, blocks } = await importPackage();
    const backend = createStagingBackend();
    const { reader } = fakeReader(false);

    await expect(
      installPackageApp("demo", { ...MANIFEST, packageCid: rootCid }, {
        blockstore: blocks,
        invoke: backend.invoke,
        license: { reader, license: LICENSE, ownerAddress: OWNER },
      }),
    ).rejects.toThrow(/not owned/i);
    expect(backend.calls).toHaveLength(0);
  });

  it("propagates install failures and keeps the staged download for retry", async () => {
    const { rootCid, blocks } = await importPackage();
    const backend = createStagingBackend();
    const failing: typeof backend.invoke = async (cmd, args) => {
      if (cmd === "install_package") throw new Error("invalid download: no wasm entry");
      return backend.invoke(cmd, args);
    };

    await expect(
      installPackageApp("demo", { ...MANIFEST, packageCid: rootCid }, {
        blockstore: blocks,
        invoke: failing,
      }),
    ).rejects.toThrow(/no wasm entry/);
    // Staging survived: a retry can resume instead of re-downloading.
    expect(backend.calls.some((c) => c.cmd === "begin_package_download")).toBe(true);
    expect(backend.calls.some((c) => c.cmd === "discard_package_download")).toBe(false);
  });
});
