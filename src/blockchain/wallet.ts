import type { PaymentReceipt } from "../shared/types";

/**
 * Minimal wallet surface the app needs. Implementations plug in a real
 * provider (browser-injected wallet, hardware wallet, RPC service...) without
 * the rest of the app knowing the details.
 */
export interface WalletProvider {
  getAddress(): Promise<string>;
  getBalanceWei(): Promise<string>;
  sendPayment(to: string, amountWei: string): Promise<PaymentReceipt>;
}
