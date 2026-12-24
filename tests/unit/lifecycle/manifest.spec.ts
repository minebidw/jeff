import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ManifestError, parseAppManifest, parseAppPackageManifest } from "../../../src/lifecycle/manifest";

const VALID = {
  id: "hello-app",
  name: "Hello App",
  version: "1.2.3",
  wasmCid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
  paymentAddress: "0x000000000000000000000000000000000000dEaD",
  priceWei: "10000000000000000",
};

const PACKAGE_CID = "bafybeidd5gytvxyzl4t2kputlq27xvh3wqm4t4q5u5nggpge7cfkp2ncmm";
const CAPSULE_CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";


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

describe("parseAppPackageManifest", () => {
  it("parses a minimal manifest with only packageCid", () => {
    expect(parseAppPackageManifest({ packageCid: PACKAGE_CID })).toEqual({ packageCid: PACKAGE_CID });
  });

  it("parses the checked-in fixture manifest", () => {
    const fixturePath = fileURLToPath(new URL("../../fixtures/apps/hello-app.package.manifest.json", import.meta.url));
    expect(existsSync(fixturePath)).toBe(true);
    const raw: unknown = JSON.parse(readFileSync(fixturePath, "utf8"));
    const manifest = parseAppPackageManifest(raw);
    expect(manifest.packageCid).toBe(PACKAGE_CID);
    expect(manifest.name).toBe("Hello App");
    expect(manifest.shortName).toBe("Hello");
    expect(manifest.fullName).toBe("Hello App — Extended Edition");
    expect(manifest.capsules).toHaveLength(3);
    expect(manifest.capsules?.[0]).toEqual({
      cid: CAPSULE_CID,
      kind: "thumbnail",
      width: 231,
      height: 87,
    });
    expect(manifest.packageSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps every optional field when valid", () => {
    const manifest = parseAppPackageManifest({
      id: "hello-app",
      version: "2.0.0",
      name: "Hello",
      shortName: "Hi",
      fullName: "Hello — Full",
      description: "A demo package.",
      capsules: [{ cid: CAPSULE_CID, kind: "hero", width: 1920, height: 1080 }],
      packageCid: PACKAGE_CID,
      packageSha256: "a".repeat(64),
    });
    expect(manifest).toEqual({
      id: "hello-app",
      version: "2.0.0",
      name: "Hello",
      shortName: "Hi",
      fullName: "Hello — Full",
      description: "A demo package.",
      capsules: [{ cid: CAPSULE_CID, kind: "hero", width: 1920, height: 1080 }],
      packageCid: PACKAGE_CID,
      packageSha256: "a".repeat(64),
    });
  });

  it("drops unknown extra fields", () => {
    expect(parseAppPackageManifest({ packageCid: PACKAGE_CID, evil: "payload" })).toEqual({
      packageCid: PACKAGE_CID,
    });
  });

  it("rejects non-objects and missing/invalid packageCid", () => {
    expect(() => parseAppPackageManifest(null)).toThrow(ManifestError);
    expect(() => parseAppPackageManifest(42)).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({})).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ packageCid: "not-a-cid" })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ packageCid: 5 })).toThrow(ManifestError);
  });

  it("rejects unsafe ids and bad versions", () => {
    expect(() => parseAppPackageManifest({ packageCid: PACKAGE_CID, id: "../evil" })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ packageCid: PACKAGE_CID, version: "1.0" })).toThrow(ManifestError);
  });

  it("rejects empty name variants and description", () => {
    expect(() => parseAppPackageManifest({ packageCid: PACKAGE_CID, name: "" })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ packageCid: PACKAGE_CID, shortName: 7 })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ packageCid: PACKAGE_CID, fullName: null })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ packageCid: PACKAGE_CID, description: "" })).toThrow(ManifestError);
  });

  it("rejects malformed capsules", () => {
    const base = { packageCid: PACKAGE_CID };
    expect(() => parseAppPackageManifest({ ...base, capsules: "nope" })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ ...base, capsules: [{ kind: "thumbnail" }] })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ ...base, capsules: [{ cid: "short" }] })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ ...base, capsules: [{ cid: CAPSULE_CID, width: 0 }] })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ ...base, capsules: [{ cid: CAPSULE_CID, height: -5 }] })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ ...base, capsules: [{ cid: CAPSULE_CID, kind: "" }] })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ ...base, capsules: [null] })).toThrow(ManifestError);
  });

  it("rejects too many capsules and malformed sha256", () => {
    const capsules = Array.from({ length: 65 }, () => ({ cid: CAPSULE_CID }));
    expect(() => parseAppPackageManifest({ packageCid: PACKAGE_CID, capsules })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ packageCid: PACKAGE_CID, packageSha256: "zz" })).toThrow(ManifestError);
    expect(() => parseAppPackageManifest({ packageCid: PACKAGE_CID, packageSha256: 123 })).toThrow(ManifestError);
  });
});
