import { describe, expect, it } from "vitest";
import type { PaymentReceipt } from "../../../src/shared/types";
import {
  createPaymentRequest,
  formatWeiToEth,
  isReceiptValidFor,
  isValidAddress,
} from "../../../src/blockchain/payments";
import { parseAppManifest } from "../../../src/lifecycle/manifest";

const DEV = "0x000000000000000000000000000000000000dEaD";

const manifest = parseAppManifest({
  id: "demo",
  name: "Demo",
  version: "1.0.0",
  wasmCid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
  paymentAddress: DEV,
  priceWei: "1500000000000000000",
});

describe("addresses", () => {
  it("accepts a valid EVM address", () => {
    expect(isValidAddress(`0x${"a".repeat(40)}`)).toBe(true);
  });

  it("rejects malformed addresses", () => {
    expect(isValidAddress("0x123")).toBe(false);
    expect(isValidAddress(`${"a".repeat(40)}`)).toBe(false);
    expect(isValidAddress(`0x${"g".repeat(40)}`)).toBe(false);
  });
});

describe("formatWeiToEth", () => {
  it("formats whole ETH", () => {
    expect(formatWeiToEth("1000000000000000000")).toBe("1");
  });

  it("formats fractions", () => {
    expect(formatWeiToEth("1500000000000000000")).toBe("1.5");
  });

  it("keeps tiny amounts", () => {
    expect(formatWeiToEth("1")).toBe("0.000000000000000001");
  });

  it("rejects negative or malformed input", () => {
    expect(() => formatWeiToEth("-1")).toThrow();
    expect(() => formatWeiToEth("1.5")).toThrow();
  });
});

describe("receipt verification", () => {
  const request = createPaymentRequest(manifest);

  const receipt = (overrides: Partial<PaymentReceipt> = {}): PaymentReceipt => ({
    txHash: "0xdeadbeef",
    chainId: 1,
    paidTo: DEV,
    amountWei: request.amountWei,
    ...overrides,
  });

  it("accepts a receipt paying the developer the exact price", () => {
    expect(isReceiptValidFor(request, receipt())).toBe(true);
  });

  it("rejects wrong recipient, wrong amount, or missing txHash", () => {
    expect(isReceiptValidFor(request, receipt({ paidTo: `0x${"b".repeat(40)}` }))).toBe(false);
    expect(isReceiptValidFor(request, receipt({ amountWei: "1" }))).toBe(false);
    expect(isReceiptValidFor(request, receipt({ txHash: "" }))).toBe(false);
  });
});
