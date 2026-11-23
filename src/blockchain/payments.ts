import type { AppManifest, PaymentReceipt, PaymentRequest } from "../shared/types";
import type { WalletProvider } from "./wallet";

export const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export function isValidAddress(address: string): boolean {
  return EVM_ADDRESS_RE.test(address);
}

const WEI_PER_ETH = 1_000_000_000_000_000_000n;

/** Format a wei amount (decimal string) as an ETH string, e.g. `1500000000000000000` -> `1.5`. */
export function formatWeiToEth(wei: string): string {
  if (!/^\d+$/.test(wei)) throw new Error(`invalid wei amount: ${wei}`);
  const value = BigInt(wei);
  const whole = value / WEI_PER_ETH;
  const rest = value % WEI_PER_ETH;
  if (rest === 0n) return whole.toString();
  const frac = rest.toString().padStart(18, "0").replace(/0+$/, "");
  return `${whole}.${frac}`;
}

export function createPaymentRequest(manifest: AppManifest): PaymentRequest {
  return { manifest, to: manifest.paymentAddress, amountWei: manifest.priceWei };
}

/** A receipt is accepted only if it pays exactly the requested amount to the developer. */
export function isReceiptValidFor(request: PaymentRequest, receipt: PaymentReceipt): boolean {
  return (
    typeof receipt.txHash === "string" &&
    receipt.txHash.length > 0 &&
    receipt.paidTo.toLowerCase() === request.to.toLowerCase() &&
    receipt.amountWei === request.amountWei
  );
}

/**
 * Pay for an app and verify the receipt before anything gets installed.
 * Throws when the balance is insufficient or the wallet returns a receipt
 * that does not match the payment request.
 */
export async function payForApp(wallet: WalletProvider, manifest: AppManifest): Promise<PaymentReceipt> {
  const request = createPaymentRequest(manifest);
  const balance = await wallet.getBalanceWei();
  if (BigInt(balance) < BigInt(request.amountWei)) {
    throw new Error(`insufficient balance: ${balance} wei < ${request.amountWei} wei`);
  }
  const receipt = await wallet.sendPayment(request.to, request.amountWei);
  if (!isReceiptValidFor(request, receipt)) {
    throw new Error("payment receipt failed verification; refusing to continue");
  }
  return receipt;
}
