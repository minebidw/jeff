/** Core domain types shared across UI, blockchain, IPFS and lifecycle modules. */

/** Manifest describing a third-party WASM app, as published by its developer. */
export interface AppManifest {
  /** File-name-safe identifier; also used to name files on disk. */
  id: string;
  name: string;
  /** SemVer `MAJOR.MINOR.PATCH`. */
  version: string;
  /** CID of the compiled WASM module on IPFS. */
  wasmCid: string;
  /** Optional sha256 hex digest the downloaded module must match. */
  wasmSha256?: string;
  /** Developer payout address. */
  paymentAddress: string;
  /** Price in wei (string to avoid precision loss). */
  priceWei: string;
}

export interface PaymentRequest {
  manifest: AppManifest;
  to: string;
  amountWei: string;
}

export interface PaymentReceipt {
  txHash: string;
  chainId: number;
  paidTo: string;
  amountWei: string;
}

export type LifecyclePhase =
  | "idle"
  | "paying"
  | "downloading"
  | "verifying"
  | "installing"
  | "installed"
  | "running"
  | "failed";

export interface AppPhase {
  phase: LifecyclePhase;
  error?: string;
}
