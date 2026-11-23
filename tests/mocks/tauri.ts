import type { PaymentReceipt } from "../../src/shared/types";
import type { WalletProvider } from "../../src/blockchain/wallet";
import type { IpfsClient } from "../../src/ipfs/client";
import type { InvokeFn } from "../../src/shared/ipc";

export interface MockInvoke {
  fn: InvokeFn;
  calls: Array<{ cmd: string; args?: Record<string, unknown> }>;
}

/** Record every command and route it to a handler; unhandled commands throw. */
export function createMockInvoke(
  handlers: Record<string, (args: Record<string, unknown> | undefined) => unknown> = {},
): MockInvoke {
  const calls: MockInvoke["calls"] = [];
  const fn: InvokeFn = async (cmd, args) => {
    calls.push({ cmd, args });
    const handler = handlers[cmd];
    if (!handler) throw new Error(`mockInvoke: no handler for "${cmd}"`);
    return handler(args);
  };
  return { fn, calls };
}

export function createFakeWallet(
  options: { address?: string; balanceWei?: string; receipt?: Partial<PaymentReceipt> } = {},
): WalletProvider {
  return {
    getAddress: async () => options.address ?? "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    getBalanceWei: async () => options.balanceWei ?? "1000000000000000000",
    sendPayment: async (to, amountWei) => ({
      txHash: "0xdeadbeef",
      chainId: 1,
      paidTo: to,
      amountWei,
      ...options.receipt,
    }),
  };
}

export function createFakeIpfs(bytes: Uint8Array): IpfsClient {
  return { fetchBytes: async () => bytes };
}
