import { describe, expect, it } from "vitest";
import { sha256Hex, sha256HexMatches } from "../../../src/shared/hash";

// Standard test vector: sha256 of the empty input.
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

describe("sha256 helpers", () => {
  it("hashes empty input to the known digest", async () => {
    expect(await sha256Hex(new Uint8Array(0))).toBe(EMPTY_SHA256);
  });

  it("matches case-insensitively", async () => {
    expect(await sha256HexMatches(EMPTY_SHA256.toUpperCase(), new Uint8Array(0))).toBe(true);
  });

  it("rejects mismatching input", async () => {
    expect(await sha256HexMatches(EMPTY_SHA256, new Uint8Array([1]))).toBe(false);
  });
});
