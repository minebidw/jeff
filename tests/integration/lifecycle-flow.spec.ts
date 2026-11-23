import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { installApp } from "../../src/lifecycle/install";
import { parseAppManifest } from "../../src/lifecycle/manifest";
import { bytesToBase64 } from "../../src/shared/bytes";
import { EMPTY_SHA256 } from "../fixtures/hashes";
import { createFakeIpfs, createFakeWallet, createMockInvoke } from "../mocks/tauri";

/** Minimal well-formed WASM module: magic bytes + version 1. */
const WASM_BYTES = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

const fixturePath = fileURLToPath(new URL("../fixtures/apps/hello-app.manifest.json", import.meta.url));
const fixtureManifest = parseAppManifest(JSON.parse(readFileSync(fixturePath, "utf8")));

function installHandlers() {
  return {
    install_app: (args?: Record<string, unknown>) => ({
      id: args?.appId,
      sizeBytes: WASM_BYTES.length,
    }),
  };
}

describe("install flow: pay -> download -> install", () => {
  it("runs every phase and ships the module to Rust as base64", async () => {
    const mock = createMockInvoke(installHandlers());
    const phases: string[] = [];

    const installed = await installApp(fixtureManifest, {
      wallet: createFakeWallet(),
      ipfs: createFakeIpfs(WASM_BYTES),
      invoke: mock.fn,
      onPhase: (phase) => phases.push(phase),
    });

    expect(phases).toEqual(["paying", "downloading", "installing", "installed"]);
    expect(mock.calls[0]).toEqual({
      cmd: "install_app",
      args: { appId: fixtureManifest.id, wasmBase64: bytesToBase64(WASM_BYTES) },
    });
    expect(installed).toEqual({ id: fixtureManifest.id, sizeBytes: WASM_BYTES.length });
  });

  it("refuses to install on an sha256 mismatch", async () => {
    const manifest = parseAppManifest({ ...fixtureManifest, wasmSha256: EMPTY_SHA256 });
    const mock = createMockInvoke(installHandlers());

    await expect(
      installApp(manifest, {
        wallet: createFakeWallet(),
        ipfs: createFakeIpfs(WASM_BYTES),
        invoke: mock.fn,
      }),
    ).rejects.toThrow(/sha256/i);
    expect(mock.calls).toHaveLength(0); // nothing reached Rust
  });

  it("refuses to start when the balance is insufficient", async () => {
    const mock = createMockInvoke(installHandlers());

    await expect(
      installApp(fixtureManifest, {
        wallet: createFakeWallet({ balanceWei: "1" }),
        ipfs: createFakeIpfs(WASM_BYTES),
        invoke: mock.fn,
      }),
    ).rejects.toThrow(/insufficient/i);
    expect(mock.calls).toHaveLength(0);
  });
});
