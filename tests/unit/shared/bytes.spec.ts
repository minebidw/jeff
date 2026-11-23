import { describe, expect, it } from "vitest";
import { base64ToBytes, bytesToBase64 } from "../../../src/shared/bytes";

describe("bytes base64 codecs", () => {
  it("encodes known bytes", () => {
    expect(bytesToBase64(new Uint8Array([1, 2, 3]))).toBe("AQID");
  });

  it("decodes known base64", () => {
    expect(Array.from(base64ToBytes("AQID"))).toEqual([1, 2, 3]);
  });

  it("round-trips empty input", () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe("");
    expect(Array.from(base64ToBytes(""))).toEqual([]);
  });

  it("round-trips chunked (>32KiB) input", () => {
    const bytes = new Uint8Array(100_000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7) % 256;
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));
  });
});
