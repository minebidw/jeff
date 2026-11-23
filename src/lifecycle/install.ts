import { payForApp } from "../blockchain/payments";
import type { WalletProvider } from "../blockchain/wallet";
import type { IpfsClient } from "../ipfs/client";
import { bytesToBase64 } from "../shared/bytes";
import { sha256HexMatches } from "../shared/hash";
import { commands, defaultInvoke, type InstalledApp, type InvokeFn } from "../shared/ipc";
import type { AppManifest, LifecyclePhase } from "../shared/types";

export type PhaseReporter = (phase: LifecyclePhase, detail?: string) => void;

export interface InstallDeps {
  wallet: WalletProvider;
  ipfs: IpfsClient;
  invoke?: InvokeFn;
  onPhase?: PhaseReporter;
}

/**
 * Orchestrate the full install flow for one app:
 * pay -> download from IPFS -> verify integrity -> hand to Rust for install.
 * The wallet and IPFS client are injected so every step is testable.
 */
export async function installApp(manifest: AppManifest, deps: InstallDeps): Promise<InstalledApp> {
  const { wallet, ipfs, invoke = defaultInvoke, onPhase = () => {} } = deps;

  onPhase("paying", manifest.paymentAddress);
  await payForApp(wallet, manifest);

  onPhase("downloading", manifest.wasmCid);
  const bytes = await ipfs.fetchBytes(manifest.wasmCid);
  if (bytes.byteLength === 0) throw new Error("downloaded module is empty");

  if (manifest.wasmSha256 !== undefined) {
    onPhase("verifying");
    const ok = await sha256HexMatches(manifest.wasmSha256, bytes);
    if (!ok) throw new Error("sha256 mismatch: downloaded module does not match the manifest");
  }

  onPhase("installing");
  const installed = await commands.installApp(manifest.id, bytesToBase64(bytes), invoke);

  onPhase("installed", installed.id);
  return installed;
}
