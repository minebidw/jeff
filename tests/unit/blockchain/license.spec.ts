import { describe, expect, it } from "vitest";
import {
  UINT_256_MAX,
  isLicenseRegistryInfo,
  isValidLicenseRef,
  isValidTypeId,
} from "../../../src/blockchain/license";

describe("isValidTypeId", () => {
  it("accepts canonical decimal uint256 strings", () => {
    expect(isValidTypeId("0")).toBe(true);
    expect(isValidTypeId("7")).toBe(true);
    expect(isValidTypeId(UINT_256_MAX.toString())).toBe(true);
  });

  it("rejects non-canonical and out-of-range ids", () => {
    expect(isValidTypeId("")).toBe(false);
    expect(isValidTypeId("007")).toBe(false); // leading zeros
    expect(isValidTypeId("-1")).toBe(false);
    expect(isValidTypeId("1a")).toBe(false);
    expect(isValidTypeId((UINT_256_MAX + 1n).toString())).toBe(false);
  });
});

describe("isValidLicenseRef", () => {
  const OK = {
    contractAddress: "0x1111111111111111111111111111111111111111",
    tokenId: "7",
  };

  it("accepts well-formed refs", () => {
    expect(isValidLicenseRef(OK)).toBe(true);
    expect(isValidLicenseRef({ ...OK, tokenId: "0" })).toBe(true);
  });

  it("rejects malformed refs", () => {
    expect(isValidLicenseRef({ ...OK, contractAddress: "0x123" })).toBe(false);
    expect(isValidLicenseRef({ ...OK, tokenId: "007" })).toBe(false);
    expect(isValidLicenseRef({ ...OK, tokenId: 7 })).toBe(false);
    expect(isValidLicenseRef(null)).toBe(false);
    expect(isValidLicenseRef("license")).toBe(false);
  });
});

describe("isLicenseRegistryInfo", () => {
  const ADDRESS = "0x2222222222222222222222222222222222222222";
  const CID_OK = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

  it("accepts single-manifest registries", () => {
    expect(isLicenseRegistryInfo({ address: ADDRESS, kind: "single-manifest", manifestCid: CID_OK })).toBe(true);
  });

  it("accepts typed registries with a valid append-only type list", () => {
    expect(isLicenseRegistryInfo({ address: ADDRESS, kind: "typed", validTypeIds: ["0", "7"] })).toBe(true);
    expect(isLicenseRegistryInfo({ address: ADDRESS, kind: "typed", validTypeIds: [] })).toBe(true);
  });

  it("rejects kind/association mismatches", () => {
    // single-manifest must not carry validTypeIds.
    expect(
      isLicenseRegistryInfo({ address: ADDRESS, kind: "single-manifest", manifestCid: CID_OK, validTypeIds: ["1"] }),
    ).toBe(false);
    // typed must not carry a single manifestCid.
    expect(isLicenseRegistryInfo({ address: ADDRESS, kind: "typed", manifestCid: CID_OK })).toBe(false);
    // typed type ids must be canonical uint256 strings.
    expect(isLicenseRegistryInfo({ address: ADDRESS, kind: "typed", validTypeIds: ["007"] })).toBe(false);
    // single-manifest manifestCid must pass validateCid.
    expect(isLicenseRegistryInfo({ address: ADDRESS, kind: "single-manifest", manifestCid: "nope" })).toBe(false);
  });

  it("rejects unknown kinds and bad addresses", () => {
    expect(isLicenseRegistryInfo({ address: ADDRESS, kind: "weird" })).toBe(false);
    expect(isLicenseRegistryInfo({ address: "0x123", kind: "typed", validTypeIds: [] })).toBe(false);
    expect(isLicenseRegistryInfo(null)).toBe(false);
  });
});
