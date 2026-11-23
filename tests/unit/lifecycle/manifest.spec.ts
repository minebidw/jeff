import { describe, expect, it } from "vitest";
import { ManifestError, parseAppManifest } from "../../../src/lifecycle/manifest";

const VALID = {
  id: "hello-app",
  name: "Hello App",
  version: "1.2.3",
  wasmCid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
  paymentAddress: "0x000000000000000000000000000000000000dEaD",
  priceWei: "10000000000000000",
};

describe("parseAppManifest", () => {
  it("parses a valid manifest", () => {
    expect(parseAppManifest(VALID)).toEqual(VALID);
  });

  it("accepts an optional valid sha256", () => {
    const withSha = parseAppManifest({ ...VALID, wasmSha256: "a".repeat(64) });
    expect(withSha.wasmSha256).toBe("a".repeat(64));
  });

  it("rejects non-objects", () => {
    expect(() => parseAppManifest(null)).toThrow(ManifestError);
    expect(() => parseAppManifest("nope")).toThrow(ManifestError);
  });

  it("rejects unsafe ids (path traversal)", () => {
    expect(() => parseAppManifest({ ...VALID, id: "../evil" })).toThrow(ManifestError);
    expect(() => parseAppManifest({ ...VALID, id: "a/b" })).toThrow(ManifestError);
  });

  it("rejects bad versions, cids, addresses and prices", () => {
    expect(() => parseAppManifest({ ...VALID, version: "1.0" })).toThrow(ManifestError);
    expect(() => parseAppManifest({ ...VALID, wasmCid: "short" })).toThrow(ManifestError);
    expect(() => parseAppManifest({ ...VALID, paymentAddress: "0x123" })).toThrow(ManifestError);
    expect(() => parseAppManifest({ ...VALID, priceWei: "-5" })).toThrow(ManifestError);
  });

  it("rejects malformed sha256 when present", () => {
    expect(() => parseAppManifest({ ...VALID, wasmSha256: "zz" })).toThrow(ManifestError);
  });
});
