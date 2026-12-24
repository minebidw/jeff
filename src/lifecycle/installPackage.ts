/**
 * Folder-based package install orchestration: license gate → crash-resumable
 * download → Rust folder install.
 *
 * This is the install step of the target flow (`docs/architecture.md` §
 * "Target flow: discovery → license → install → run (folder-based)"):
 * purchase happens separately; the license step here is an ownership check
 * only, driven by an injected `LicenseContractReader` so the chain client
 * stays replaceable.
 */

import type { AppPackageManifest, LifecyclePhase } from "../shared/types";
import type { LicenseContractReader, LicenseRef } from "../blockchain/license";
import { commands, defaultInvoke, type InstalledApp, type InvokeFn } from "../shared/ipc";
import { downloadPackage, type PackageDownloadDeps } from "./packageDownload";

/** Re-export the download surface for install callers. */
export { downloadPackage, isPackageDownloadCancelled, PackageDownloadCancelledError } from "./packageDownload";
export type { PackageDownloadDeps } from "./packageDownload";

export type PhaseReporter = (phase: LifecyclePhase, detail?: string) => void;

/** Injectable license-ownership gate (target-flow step 4). */
export interface InstallLicenseGate {
  /** Registry reader used for the on-chain ownership check. */
  reader: LicenseContractReader;
  /** The app's license NFT (registry contract + token id). */
  license: LicenseRef;
  /** Address that must own the license NFT (typically the wallet address). */
  ownerAddress: string;
}

/** Injected collaborators for `installPackageApp`. */
export interface InstallPackageDeps extends Omit<PackageDownloadDeps, "invoke"> {
  /** IPC override for tests; defaults to the real Tauri bridge. */
  invoke?: InvokeFn;
  /** Progress callback invoked once per phase transition. */
  onPhase?: PhaseReporter;
  /** License gate; when omitted the ownership check is skipped (dev mode). */
  license?: InstallLicenseGate;
}

/**
 * Install a folder-based app package end to end:
 *
 * 1. verify the caller owns the app's license NFT, when a gate is injected;
 * 2. download the package tree into the crash-resumable staging area
 *    (`downloadPackage`);
 * 3. hand the staged download to Rust (`install_package`), which promotes it
 *    into `<apps>/<id>/{wasm,shaders,assets,usr}` and discards the staging
 *    folder on success.
 *
 * @param appId Install/staging app id (safe slug; names the app folder).
 * @param manifest Validated package manifest (see `parseAppPackageManifest`).
 * @param deps Injected collaborators, phase/progress reporters, license gate.
 * @returns The installed app record as reported by Rust.
 * @throws {Error} If the license gate reports non-ownership, the download
 *   fails or is cancelled, or the Rust install command rejects (incomplete
 *   staging, layout violations, wasm compile-check failure, IO errors). On a
 *   Rust rejection the staging download is kept and a retry resumes it.
 *
 * Postconditions:
 * - `onPhase` was called in the order `verifying` (iff a license gate was
 *   injected), `downloading`, `installing`, `installed`.
 * - On success the app folder exists with the package contents and the
 *   staging folder no longer exists (Rust discarded it).
 */
export async function installPackageApp(
  appId: string,
  manifest: AppPackageManifest,
  deps: InstallPackageDeps,
): Promise<InstalledApp> {
  const {
    invoke = defaultInvoke,
    onPhase = () => {},
    license,
    blockstore,
    signal,
    chunkSize,
    onProgress,
  } = deps;

  if (license !== undefined) {
    onPhase("verifying", license.license.tokenId);
    const owned = await license.reader.isLicenseOwnedBy(
      license.license.contractAddress,
      license.license.tokenId,
      license.ownerAddress,
    );
    if (!owned) {
      throw new Error(
        `license ${license.license.tokenId} is not owned by ${license.ownerAddress}; ` +
          "purchase is conducted separately from installation",
      );
    }
  }

  onPhase("downloading", manifest.packageCid);
  await downloadPackage(appId, manifest.packageCid, {
    blockstore,
    invoke,
    signal,
    chunkSize,
    onProgress,
  });

  onPhase("installing");
  const installed = await commands.installPackage(appId, manifest.packageCid, invoke);

  onPhase("installed", installed.entryPoint);
  return installed;
}
