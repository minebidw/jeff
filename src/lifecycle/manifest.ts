import { isValidAddress } from "../blockchain/payments";
import { validateCid } from "../ipfs/gateway";
import type { AppManifest } from "../shared/types";

export class ManifestError extends Error {}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const SHA256_RE = /^[0-9a-fA-F]{64}$/;
const WEI_RE = /^\d+$/;

/**
 * Parse and validate an untrusted manifest (e.g. fetched from IPFS).
 * Every field is checked here so downstream code can trust the shape.
 */
export function parseAppManifest(raw: unknown): AppManifest {
  if (typeof raw !== "object" || raw === null) {
    throw new ManifestError("manifest must be a JSON object");
  }
  const m = raw as Record<string, unknown>;
  const str = (field: string): string => {
    const v = m[field];
    if (typeof v !== "string" || v.length === 0) {
      throw new ManifestError(`manifest.${field} must be a non-empty string`);
    }
    return v;
  };

  const id = str("id");
  if (!ID_RE.test(id)) {
    throw new ManifestError(`manifest.id is not a safe identifier: ${id}`);
  }
  const name = str("name");
  const version = str("version");
  if (!VERSION_RE.test(version)) {
    throw new ManifestError(`manifest.version must be MAJOR.MINOR.PATCH: ${version}`);
  }
  const wasmCid = str("wasmCid");
  if (!validateCid(wasmCid)) {
    throw new ManifestError(`manifest.wasmCid is not a valid CID: ${wasmCid}`);
  }
  const paymentAddress = str("paymentAddress");
  if (!isValidAddress(paymentAddress)) {
    throw new ManifestError(`manifest.paymentAddress is not a valid address: ${paymentAddress}`);
  }
  const priceWei = str("priceWei");
  if (!WEI_RE.test(priceWei)) {
    throw new ManifestError(`manifest.priceWei must be a non-negative integer (wei): ${priceWei}`);
  }

  const manifest: AppManifest = { id, name, version, wasmCid, paymentAddress, priceWei };
  if (m.wasmSha256 !== undefined) {
    if (typeof m.wasmSha256 !== "string" || !SHA256_RE.test(m.wasmSha256)) {
      throw new ManifestError("manifest.wasmSha256 must be a 64-char hex digest");
    }
    manifest.wasmSha256 = m.wasmSha256;
  }
  return manifest;
}
