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

/** One advertised capsule (store-grid) image of a package manifest. */
export interface CapsuleImage {
  /** Canonical CID of the image content on IPFS. */
  cid: string;
  /** Free-form kind tag (`thumbnail`, `header`, `hero`, ...). */
  kind?: string;
  /** Image width in pixels, when the manifest declares it. */
  width?: number;
  /** Image height in pixels, when the manifest declares it. */
  height?: number;
}

/**
 * Folder-based package manifest: links an app to its downloadable package
 * folder (`packageCid`). Payment terms are deliberately absent — pricing
 * comes from the license/payment layer. See `docs/architecture.md`
 * § "Manifest specification".
 */
export interface AppPackageManifest {
  /** Canonical CID of the package root directory to download. */
  packageCid: string;
  /** Optional install id; defaults to the registry/license identity. */
  id?: string;
  /** SemVer `MAJOR.MINOR.PATCH`. */
  version?: string;
  /** User-visible display name. */
  name?: string;
  /** Short name for tight UI layouts. */
  shortName?: string;
  /** Fully qualified product name. */
  fullName?: string;
  /** Store-grid description. */
  description?: string;
  /** Advertised capsule images (thumbnails, banners, screenshots...). */
  capsules?: CapsuleImage[];
  /** Optional sha256 hex digest the downloaded package root must match. */
  packageSha256?: string;
}
