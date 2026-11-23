import { describe, expect, it } from "vitest";
import { buildGatewayUrl, normalizeCid, validateCid } from "../../../src/ipfs/gateway";

const CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

describe("normalizeCid", () => {
  it("strips ipfs:// and slashes", () => {
    expect(normalizeCid(`ipfs://${CID}`)).toBe(CID);
    expect(normalizeCid(`/${CID}/`)).toBe(CID);
    expect(normalizeCid(CID)).toBe(CID);
  });
});

describe("validateCid", () => {
  it("accepts plausible CIDs", () => {
    expect(validateCid(CID)).toBe(true);
  });

  it("rejects junk", () => {
    expect(validateCid("short")).toBe(false);
    expect(validateCid("")).toBe(false);
    expect(validateCid("has space in it yes")).toBe(false);
  });
});

describe("buildGatewayUrl", () => {
  it("joins gateway and cid", () => {
    expect(buildGatewayUrl("https://ipfs.io", CID)).toBe(`https://ipfs.io/ipfs/${CID}`);
    expect(buildGatewayUrl("https://ipfs.io/", `ipfs://${CID}`)).toBe(`https://ipfs.io/ipfs/${CID}`);
  });

  it("rejects empty gateway or invalid cid", () => {
    expect(() => buildGatewayUrl("", CID)).toThrow();
    expect(() => buildGatewayUrl("https://ipfs.io", "bad cid")).toThrow();
  });
});
