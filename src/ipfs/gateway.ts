/** CID normalization/validation and IPFS gateway URL building. */

export const DEFAULT_GATEWAY = "https://ipfs.io";
const IPFS_URI_PREFIX = "ipfs://";

/** Strip `ipfs://` prefixes and surrounding slashes from a CID reference. */
export function normalizeCid(cid: string): string {
  let out = cid.trim();
  if (out.toLowerCase().startsWith(IPFS_URI_PREFIX)) out = out.slice(IPFS_URI_PREFIX.length);
  return out.replace(/^\/+/, "").replace(/\/+$/, "");
}

/** Loose structural check: CIDs are base32/base58-ish tokens; deeper checks happen on download. */
export function validateCid(cid: string): boolean {
  const normalized = normalizeCid(cid);
  return /^[A-Za-z0-9]{8,100}$/.test(normalized);
}

export function buildGatewayUrl(gateway: string, cid: string): string {
  const normalized = normalizeCid(cid);
  if (!validateCid(normalized)) throw new Error(`invalid CID: ${cid}`);
  const base = gateway.trim().replace(/\/+$/, "");
  if (base.length === 0) throw new Error("gateway must not be empty");
  return `${base}/ipfs/${normalized}`;
}
