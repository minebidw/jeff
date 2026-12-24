/**
 * ERC-721 app licenses — the blockchain identity layer (see
 * `docs/architecture.md` § "App identity & licenses").
 *
 * jeff identifies apps by ERC-721 NFTs: owning the NFT is owning a license
 * (license ID) for the app. The NFT's contract — the "license registry" — is
 * the on-chain source of truth linking licenses to installable content:
 *
 * - A registry **without** type IDs (`kind: "single-manifest"`) MUST provide a
 *   single manifest CID that applies to every NFT it manages.
 * - A registry **with** a list of valid type IDs (`kind: "typed"`) MUST
 *   associate every valid type ID with a manifest CID and MUST provide that
 *   association to callers; every NFT it manages MUST be associated with a
 *   type ID, and it MUST provide a way to check the type ID of any
 *   caller-specified NFT. The list of valid type IDs is **append-only**: the
 *   contract MUST NOT allow removal of valid type IDs (removal would break
 *   existing NFTs).
 *
 * This module declares the domain types and the reader interface; concrete
 * readers are implemented on top of `viem` against deployed registries.
 */

import { EVM_ADDRESS_RE } from "./payments";
import { validateCid } from "../ipfs/gateway";

/**
 * A license: an ERC-721 NFT managed by `contractAddress` with id `tokenId`.
 *
 * Both fields are strings so no precision is ever lost: contract addresses
 * are 20-byte hex, token ids are uint256 on-chain and carried as canonical
 * decimal strings (see `isValidTypeId`).
 */
export interface LicenseRef {
  /** Address of the ERC-721 license registry contract (`0x` + 40 hex). */
  contractAddress: string;
  /** Token id as a canonical decimal string (no leading zeros, ≤ 2^256−1). */
  tokenId: string;
}

/** Largest uint256 value, the on-chain domain of type/token ids. */
export const UINT_256_MAX = 2n ** 256n - 1n;

const DECIMAL_RE = /^\d+$/;

/**
 * Check whether `typeId` is a canonical decimal uint256 (on-chain type ids are
 * uint256; TypeScript carries them as lossless strings).
 *
 * @param typeId Candidate type id.
 * @returns `true` iff `typeId` is decimal digits only, has no leading zeros
 *   (except the literal `"0"`), and is at most `UINT_256_MAX`.
 */
export function isValidTypeId(typeId: string): boolean {
  if (!DECIMAL_RE.test(typeId)) return false;
  if (typeId.length > 1 && typeId.startsWith("0")) return false;
  return BigInt(typeId) <= UINT_256_MAX;
}

/**
 * Check whether `value` is a well-formed license reference.
 *
 * @param value Untrusted value (e.g. user input, chain-derived JSON).
 * @returns `true` iff `value` is an object whose `contractAddress` matches
 *   `EVM_ADDRESS_RE` and whose `tokenId` passes `isValidTypeId`.
 */
export function isValidLicenseRef(value: unknown): value is LicenseRef {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.contractAddress === "string" &&
    EVM_ADDRESS_RE.test(v.contractAddress) &&
    typeof v.tokenId === "string" &&
    isValidTypeId(v.tokenId)
  );
}

/** Which manifest-CID association a license registry contract provides. */
export type LicenseRegistryKind = "single-manifest" | "typed";

/**
 * What jeff knows about one license registry contract.
 *
 * Invariants by kind (per the blockchain specification):
 * - `"single-manifest"`: `manifestCid` is the one CID for all NFTs of the
 *   contract; `validTypeIds` is absent.
 * - `"typed"`: `validTypeIds` lists the valid type IDs (append-only on-chain);
 *   `manifestCid` is absent — per-type CIDs come from
 *   `LicenseContractReader.manifestCidForType`.
 */
export interface LicenseRegistryInfo {
  /** Registry contract address (`0x` + 40 hex). */
  address: string;
  /** Which manifest association the contract provides. */
  kind: LicenseRegistryKind;
  /** `"single-manifest"` only: the single manifest CID. */
  manifestCid?: string;
  /** `"typed"` only: append-only list of valid type IDs (may be empty). */
  validTypeIds?: readonly string[];
}

/**
 * Check whether `value` is a well-formed registry description whose fields are
 * consistent with its declared `kind`.
 *
 * @param value Untrusted value (e.g. chain-derived data).
 * @returns `true` iff `value` is an object with a valid `address`, a known
 *   `kind`, and — per kind — exactly the required association: a valid
 *   `manifestCid` for `"single-manifest"` (without `validTypeIds`), or a
 *   `validTypeIds` array of canonical uint256 strings for `"typed"` (without
 *   `manifestCid`).
 */
export function isLicenseRegistryInfo(value: unknown): value is LicenseRegistryInfo {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.address !== "string" || !EVM_ADDRESS_RE.test(v.address)) return false;
  if (v.kind === "single-manifest") {
    if (v.validTypeIds !== undefined) return false;
    return typeof v.manifestCid === "string" && validateCid(v.manifestCid);
  }

/**
 * Read-side surface jeff needs from a license registry contract. Concrete
 * implementations wrap `viem` clients; every method talks to the contract and
 * validates untrusted chain data before returning it.
 */
export interface LicenseContractReader {
  /**
   * Describe a registry: its kind plus the manifest association it provides.
   *
   * @param address Registry contract address.
   * @returns A description satisfying `isLicenseRegistryInfo`.
   * @throws {Error} If the address is not a contract, calls revert, or the
   *   contract exposes neither association required by the spec.
   */
  describeRegistry(address: string): Promise<LicenseRegistryInfo>;

  /**
   * Manifest CID associated with one valid type ID (typed registries).
   *
   * @param address Registry contract address.
   * @param typeId Type id as a canonical decimal uint256 string.
   * @returns A CID passing `validateCid`.
   * @throws {Error} If the type id is invalid, not valid on-chain, or the
   *   call fails.
   */
  manifestCidForType(address: string, typeId: string): Promise<string>;

  /**
   * Type ID of a caller-specified NFT (typed registries; required by spec).
   *
   * @param address Registry contract address.
   * @param tokenId License token id as a canonical decimal uint256 string.
   * @returns The associated type id as a canonical decimal uint256 string.
   * @throws {Error} If the token id is invalid, the token does not exist, or
   *   the call fails.
   */
  typeIdOf(address: string, tokenId: string): Promise<string>;

  /**
   * Check whether a license NFT exists (i.e. is an active license).
   *
   * @param address Registry contract address.
   * @param tokenId License token id as a canonical decimal uint256 string.
   * @returns `true` iff the token exists (an owner can be resolved).
   * @throws {Error} If the token id is invalid or the call fails.
   */
  isLicenseActive(address: string, tokenId: string): Promise<boolean>;

  /**
   * Verify that `ownerAddress` owns the license NFT — the install-flow gate
   * (target flow step 4); purchase is conducted separately.
   *
   * @param address Registry contract address.
   * @param tokenId License token id as a canonical decimal uint256 string.
   * @param ownerAddress Candidate owner address, typically the wallet
   *   address of the logged-in user.
   * @returns `true` iff the token exists and its on-chain owner equals
   *   `ownerAddress` (case-insensitive address comparison).
   * @throws {Error} If the address or token id is invalid, the token does
   *   not exist, or the call fails.
   */
  isLicenseOwnedBy(address: string, tokenId: string, ownerAddress: string): Promise<boolean>;
}

/**
 * Reference human-readable ABI of the default license registry jeff expects
 * (parseable with viem's `parseAbi`). Deployed registries MAY differ; readers
 * adapt via `LicenseContractReader` implementations. On-chain ids are uint256
 * and map to canonical decimal strings in this module's types.
 */
export const ERC721_APP_REGISTRY_ABI = [
  "function supportsInterface(bytes4 interfaceId) view returns (bool)",
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function balanceOf(address owner) view returns (uint256)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function tokenURI(uint256 tokenId) view returns (string)",
  "function manifestCid() view returns (string)",
  "function validTypeIds() view returns (uint256[])",
  "function manifestCidOfType(uint256 typeId) view returns (string)",
  "function typeIdOf(uint256 tokenId) view returns (uint256)",
  "function isTypeValid(uint256 typeId) view returns (bool)",
] as const;

  if (v.kind === "typed") {
    if (v.manifestCid !== undefined) return false;
    if (!Array.isArray(v.validTypeIds)) return false;
    return v.validTypeIds.every((id) => typeof id === "string" && isValidTypeId(id));
  }
  return false;
}
